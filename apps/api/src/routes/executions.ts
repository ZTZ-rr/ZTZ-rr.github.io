import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppDeps } from '../deps'
import { rateLimit } from '../lib/rate-limit'
import { readCookie, SESSION_COOKIE } from '../lib/session'
import { createAuthGuards, findSessionUser } from '../plugins/auth'
import type { InteractiveSession, SandboxFile } from '../sandbox/types'

const idParams = z.object({ id: z.string().uuid() })
const runSchema = z.object({
  command: z.string().trim().min(1).max(4000),
  fileIds: z.array(z.string().uuid()).max(20).default([]),
})

interface ExecutionRow {
  id: string
  command: string
  status: string
  exit_code: number | null
  timed_out: boolean
  error: string | null
  created_at: Date
  started_at: Date | null
  finished_at: Date | null
  duration_ms: number | null
}

const EXECUTION_COLUMNS = `id, command, status, exit_code AS "exitCode", timed_out AS "timedOut",
  error, created_at AS "createdAt", started_at AS "startedAt", finished_at AS "finishedAt",
  duration_ms AS "durationMs"`

export function registerExecutionRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { db, storage, sandbox, config, limiter } = deps
  const { authenticate, csrf } = createAuthGuards(db, config)
  const startLimit = rateLimit(limiter, 'execution', 20, 10 * 60)
  const running = new Map<string, AbortController>()

  async function activeCount(userId: string): Promise<number> {
    const result = await db.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM executions
       WHERE owner_id = $1 AND status IN ('queued', 'running')`,
      [userId],
    )
    return result.rows[0]?.count ?? 0
  }

  async function runExecution(
    executionId: string,
    userId: string,
    command: string,
    fileIds: string[],
  ): Promise<void> {
    if (!sandbox) return
    const controller = new AbortController()
    running.set(executionId, controller)
    const started = Date.now()
    const maxLog = config.SANDBOX_MAX_OUTPUT_KB * 1024
    let output = ''

    try {
      // Claim the queued row. If it was cancelled in the meantime, do nothing.
      const claimed = await db.query(
        `UPDATE executions SET status = 'running', started_at = now()
         WHERE id = $1 AND status = 'queued' RETURNING id`,
        [executionId],
      )
      if (!claimed.rowCount) return
      const files = await db.query<{ name: string; storage_key: string }>(
        `SELECT name, storage_key FROM files
         WHERE id = ANY($1::uuid[]) AND owner_id = $2 AND deleted_at IS NULL`,
        [fileIds, userId],
      )
      const sandboxFiles: SandboxFile[] = []
      for (const file of files.rows) {
        sandboxFiles.push({ name: file.name, stream: await storage.getStream(file.storage_key) })
      }

      const result = await sandbox.run({
        executionId,
        command,
        files: sandboxFiles,
        signal: controller.signal,
        onOutput: (chunk) => {
          if (output.length >= maxLog) return
          output += chunk.slice(0, maxLog - output.length)
        },
      })

      const status = result.timedOut
        ? 'timeout'
        : controller.signal.aborted
          ? 'cancelled'
          : result.exitCode === 0
            ? 'succeeded'
            : 'failed'
      await db.query(
        `UPDATE executions
         SET status = $1, exit_code = $2, output = $3, timed_out = $4,
             finished_at = now(), duration_ms = $5
         WHERE id = $6`,
        [status, result.exitCode, output, result.timedOut, Date.now() - started, executionId],
      )
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 500) : 'sandbox error'
      await db
        .query(
          `UPDATE executions SET status = 'failed', error = $1, output = $2,
             finished_at = now(), duration_ms = $3 WHERE id = $4`,
          [message, output, Date.now() - started, executionId],
        )
        .catch(() => {})
    } finally {
      running.delete(executionId)
    }
  }

  app.post('/executions', { preHandler: [authenticate, csrf, startLimit] }, async (request, reply) => {
    if (!sandbox) return reply.code(503).send({ error: 'sandbox_unavailable' })
    const user = request.user!
    const body = runSchema.parse(request.body)

    if ((await activeCount(user.id)) >= config.EXECUTION_CONCURRENCY) {
      return reply.code(429).send({ error: 'too_many_executions' })
    }
    if (body.fileIds.length > 0) {
      const owned = await db.query(
        `SELECT id FROM files WHERE id = ANY($1::uuid[]) AND owner_id = $2 AND deleted_at IS NULL`,
        [body.fileIds, user.id],
      )
      if (owned.rowCount !== body.fileIds.length) {
        return reply.code(404).send({ error: 'file_not_found' })
      }
    }

    const inserted = await db.query<{ id: string }>(
      `INSERT INTO executions (owner_id, command, file_ids) VALUES ($1, $2, $3) RETURNING id`,
      [user.id, body.command, body.fileIds],
    )
    const executionId = inserted.rows[0]!.id
    void runExecution(executionId, user.id, body.command, body.fileIds)
    return reply.code(202).send({ execution: { id: executionId, status: 'queued' } })
  })

  app.get('/executions', { preHandler: [authenticate] }, async (request) => {
    const result = await db.query<ExecutionRow>(
      `SELECT ${EXECUTION_COLUMNS} FROM executions
       WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [request.user!.id],
    )
    return { executions: result.rows }
  })

  app.get('/executions/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const result = await db.query<ExecutionRow & { output: string }>(
      `SELECT ${EXECUTION_COLUMNS}, output FROM executions WHERE id = $1 AND owner_id = $2`,
      [id, request.user!.id],
    )
    const execution = result.rows[0]
    if (!execution) return reply.code(404).send({ error: 'not_found' })
    return { execution }
  })

  app.post('/executions/:id/cancel', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const userId = request.user!.id
    const result = await db.query<{ status: string }>(
      'SELECT status FROM executions WHERE id = $1 AND owner_id = $2',
      [id, userId],
    )
    const row = result.rows[0]
    if (!row) return reply.code(404).send({ error: 'not_found' })
    if (row.status === 'queued') {
      await db.query(
        `UPDATE executions SET status = 'cancelled', finished_at = now()
         WHERE id = $1 AND status = 'queued'`,
        [id],
      )
    }
    running.get(id)?.abort()
    return { ok: true }
  })

  // Interactive terminal. Auth is done manually because this is a raw WebSocket upgrade.
  app.get('/terminal', { websocket: true }, async (socket, request) => {
    const origin = request.headers.origin
    if (origin && origin !== config.BASE_URL) {
      socket.send(JSON.stringify({ type: 'error', error: 'bad_origin' }))
      socket.close()
      return
    }
    const token = readCookie(request.headers.cookie, SESSION_COOKIE)
    const user = await findSessionUser(db, token)
    if (!user) {
      socket.send(JSON.stringify({ type: 'error', error: 'unauthorized' }))
      socket.close()
      return
    }
    if (!sandbox) {
      socket.send(JSON.stringify({ type: 'error', error: 'sandbox_unavailable' }))
      socket.close()
      return
    }
    if ((await activeCount(user.id)) >= config.EXECUTION_CONCURRENCY) {
      socket.send(JSON.stringify({ type: 'error', error: 'too_many_executions' }))
      socket.close()
      return
    }

    const inserted = await db.query<{ id: string }>(
      `INSERT INTO executions (owner_id, command, status, started_at)
       VALUES ($1, '[interactive terminal]', 'running', now()) RETURNING id`,
      [user.id],
    )
    const executionId = inserted.rows[0]!.id
    const started = Date.now()

    const finishRecord = (status: string): void => {
      void db
        .query(
          `UPDATE executions SET status = $1, finished_at = now(), duration_ms = $2
           WHERE id = $3 AND status = 'running'`,
          [status, Date.now() - started, executionId],
        )
        .catch(() => {})
    }

    let session: InteractiveSession | null = null
    try {
      session = await sandbox.openTerminal({
        onOutput: (data) => {
          if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'output', data }))
        },
        onExit: () => {
          finishRecord('succeeded')
          if (socket.readyState === 1) socket.close()
        },
      })
    } catch {
      finishRecord('failed')
      socket.send(JSON.stringify({ type: 'error', error: 'sandbox_unavailable' }))
      socket.close()
      return
    }

    const activeSession = session
    socket.send(JSON.stringify({ type: 'ready', executionId }))

    socket.on('message', (raw: Buffer) => {
      try {
        const message = JSON.parse(raw.toString()) as {
          type?: string
          data?: string
          cols?: number
          rows?: number
        }
        if (message.type === 'input' && typeof message.data === 'string') {
          activeSession.write(message.data)
        } else if (
          message.type === 'resize' &&
          typeof message.cols === 'number' &&
          typeof message.rows === 'number'
        ) {
          void activeSession.resize(message.cols, message.rows)
        }
      } catch {
        // ignore malformed frames
      }
    })

    socket.on('close', () => {
      void activeSession.close()
    })
  })
}
