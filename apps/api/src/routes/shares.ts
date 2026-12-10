import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppDeps } from '../deps'
import { audit } from '../lib/audit'
import { contentDisposition } from '../lib/http'
import { hashPassword, verifyPassword } from '../lib/password'
import { rateLimit } from '../lib/rate-limit'
import { createUnlockToken, shareIsActive, verifyUnlockToken } from '../lib/share'
import { newToken, sha256 } from '../lib/session'
import { createAuthGuards } from '../plugins/auth'

const idParams = z.object({ id: z.string().uuid() })
const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
const downloadQuery = z.object({ token: z.string().max(512).optional() })
const createSchema = z.object({
  expiresInHours: z.number().int().min(1).max(720).optional(),
  password: z.string().min(1).max(128).optional(),
})
const unlockSchema = z.object({ password: z.string().min(1).max(128) })

interface ShareLookup {
  id: string
  password_hash: string | null
  expires_at: Date | null
  revoked_at: Date | null
  name: string
  size: string
  mime: string
  storage_key: string
  deleted_at: Date | null
}

export function registerShareRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { db, config, storage, limiter } = deps
  const { authenticate, csrf } = createAuthGuards(db, config)
  const createLimit = rateLimit(limiter, 'share-create', 30, 10 * 60)
  const publicLimit = rateLimit(limiter, 'share-public', 120, 60)

  async function lookup(token: string): Promise<ShareLookup | null> {
    const result = await db.query<ShareLookup>(
      `SELECT s.id, s.password_hash, s.expires_at, s.revoked_at,
              f.name, f.size, f.mime, f.storage_key, f.deleted_at
       FROM shares s JOIN files f ON f.id = s.file_id
       WHERE s.token_hash = $1`,
      [sha256(token)],
    )
    return result.rows[0] ?? null
  }

  function isActive(share: ShareLookup): boolean {
    return !share.deleted_at && shareIsActive(share)
  }

  app.post('/files/:id/shares', { preHandler: [authenticate, csrf, createLimit] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const body = createSchema.parse(request.body ?? {})
    const userId = request.user!.id

    const file = await db.query(
      'SELECT 1 FROM files WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
      [id, userId],
    )
    if (!file.rowCount) return reply.code(404).send({ error: 'not_found' })

    const token = newToken()
    const expiresAt = body.expiresInHours
      ? new Date(Date.now() + body.expiresInHours * 3_600_000)
      : null
    const passwordHash = body.password ? await hashPassword(body.password) : null

    const result = await db.query<{ id: string }>(
      `INSERT INTO shares (file_id, owner_id, token_hash, password_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id, userId, sha256(token), passwordHash, expiresAt],
    )
    await audit(db, {
      userId,
      action: 'share.create',
      ip: request.ip,
      metadata: { fileId: id, shareId: result.rows[0]?.id },
    })
    return reply.code(201).send({
      share: {
        id: result.rows[0]?.id,
        url: `${config.BASE_URL}/s/${token}`,
        token,
        expiresAt,
        passwordProtected: passwordHash !== null,
      },
    })
  })

  app.get('/files/:id/shares', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const file = await db.query(
      'SELECT 1 FROM files WHERE id = $1 AND owner_id = $2',
      [id, request.user!.id],
    )
    if (!file.rowCount) return reply.code(404).send({ error: 'not_found' })

    const result = await db.query(
      `SELECT id, expires_at AS "expiresAt", revoked_at AS "revokedAt",
              download_count AS "downloadCount", created_at AS "createdAt",
              (password_hash IS NOT NULL) AS "passwordProtected"
       FROM shares WHERE file_id = $1 ORDER BY created_at DESC`,
      [id],
    )
    return { shares: result.rows }
  })

  app.delete('/shares/:id', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const result = await db.query(
      `UPDATE shares SET revoked_at = now()
       WHERE id = $1 AND owner_id = $2 AND revoked_at IS NULL RETURNING id`,
      [id, request.user!.id],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'not_found' })
    return { ok: true }
  })

  // ---------- public share endpoints ----------

  app.get('/s/:token', { preHandler: [publicLimit] }, async (request, reply) => {
    const { token } = tokenParams.parse(request.params)
    const share = await lookup(token)
    if (!share || !isActive(share)) return reply.code(404).send({ error: 'not_found' })
    return {
      fileName: share.name,
      size: share.size,
      mime: share.mime,
      passwordProtected: share.password_hash !== null,
      expiresAt: share.expires_at,
    }
  })

  app.post('/s/:token/unlock', { preHandler: [publicLimit] }, async (request, reply) => {
    const { token } = tokenParams.parse(request.params)
    const { password } = unlockSchema.parse(request.body)
    const share = await lookup(token)
    if (!share || !isActive(share)) return reply.code(404).send({ error: 'not_found' })
    if (!share.password_hash) return { token: null }

    const allowed = await limiter.hit(`share-unlock:${request.ip}`, 10, 15 * 60)
    if (!allowed.allowed) return reply.code(429).send({ error: 'rate_limited' })

    if (!(await verifyPassword(share.password_hash, password))) {
      return reply.code(401).send({ error: 'invalid_password' })
    }
    return { token: createUnlockToken(config.APP_SECRET, share.id, 300) }
  })

  app.get('/s/:token/download', { preHandler: [publicLimit] }, async (request, reply) => {
    const { token } = tokenParams.parse(request.params)
    const query = downloadQuery.parse(request.query)
    const share = await lookup(token)
    if (!share || !isActive(share)) return reply.code(404).send({ error: 'not_found' })

    if (share.password_hash) {
      const unlock = query.token
      if (!unlock || !verifyUnlockToken(config.APP_SECRET, share.id, unlock)) {
        return reply.code(401).send({ error: 'password_required' })
      }
    }

    await db.query('UPDATE shares SET download_count = download_count + 1 WHERE id = $1', [share.id])
    const stream = await storage.getStream(share.storage_key)
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', contentDisposition(share.name))
      .header('x-content-type-options', 'nosniff')
      .send(stream)
  })
}
