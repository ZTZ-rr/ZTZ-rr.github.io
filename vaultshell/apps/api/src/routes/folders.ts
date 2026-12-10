import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppDeps } from '../deps'
import { audit } from '../lib/audit'
import { isPgUniqueViolation } from '../lib/errors'
import { createAuthGuards } from '../plugins/auth'

const folderName = z.string().trim().min(1).max(120)
const createSchema = z.object({
  name: folderName,
  parentId: z.string().uuid().nullish(),
})
const updateSchema = z.object({
  name: folderName.optional(),
  parentId: z.string().uuid().nullable().optional(),
})
const idParams = z.object({ id: z.string().uuid() })

interface FolderRow {
  id: string
  parentId: string | null
  name: string
  createdAt: Date
}

const FOLDER_COLUMNS = 'id, parent_id AS "parentId", name, created_at AS "createdAt"'

export function registerFolderRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { db, config } = deps
  const { authenticate, csrf } = createAuthGuards(db, config)

  app.get('/folders', { preHandler: [authenticate] }, async (request) => {
    const result = await db.query<FolderRow>(
      `SELECT ${FOLDER_COLUMNS} FROM folders
       WHERE owner_id = $1 AND deleted_at IS NULL
       ORDER BY lower(name)`,
      [request.user!.id],
    )
    return { folders: result.rows }
  })

  app.post('/folders', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const body = createSchema.parse(request.body)
    const userId = request.user!.id

    if (body.parentId) {
      const parent = await db.query(
        'SELECT 1 FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
        [body.parentId, userId],
      )
      if (!parent.rowCount) return reply.code(404).send({ error: 'parent_not_found' })
    }

    try {
      const result = await db.query<FolderRow>(
        `INSERT INTO folders (owner_id, parent_id, name)
         VALUES ($1, $2, $3) RETURNING ${FOLDER_COLUMNS}`,
        [userId, body.parentId ?? null, body.name],
      )
      await audit(db, {
        userId,
        action: 'folder.create',
        ip: request.ip,
        metadata: { folderId: result.rows[0]?.id },
      })
      return reply.code(201).send({ folder: result.rows[0] })
    } catch (err) {
      if (isPgUniqueViolation(err)) return reply.code(409).send({ error: 'folder_exists' })
      throw err
    }
  })

  app.patch('/folders/:id', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const body = updateSchema.parse(request.body)
    const userId = request.user!.id

    const existing = await db.query<FolderRow>(
      `SELECT ${FOLDER_COLUMNS} FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL`,
      [id, userId],
    )
    const folder = existing.rows[0]
    if (!folder) return reply.code(404).send({ error: 'not_found' })

    if (body.parentId !== undefined && body.parentId !== null) {
      if (body.parentId === id) return reply.code(400).send({ error: 'invalid_parent' })
      const parent = await db.query(
        'SELECT 1 FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
        [body.parentId, userId],
      )
      if (!parent.rowCount) return reply.code(404).send({ error: 'parent_not_found' })

      // Moving a folder under one of its own descendants would create a cycle.
      const cycle = await db.query(
        `WITH RECURSIVE tree AS (
           SELECT id FROM folders WHERE id = $1 AND owner_id = $2
           UNION ALL
           SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
           WHERE f.deleted_at IS NULL
         )
         SELECT 1 FROM tree WHERE id = $3`,
        [id, userId, body.parentId],
      )
      if (cycle.rowCount) return reply.code(400).send({ error: 'invalid_parent' })
    }

    const sets = ['updated_at = now()']
    const params: unknown[] = [id, userId]
    if (body.name !== undefined) {
      params.push(body.name)
      sets.push(`name = $${params.length}`)
    }
    if (body.parentId !== undefined) {
      params.push(body.parentId)
      sets.push(`parent_id = $${params.length}`)
    }

    try {
      const result = await db.query<FolderRow>(
        `UPDATE folders SET ${sets.join(', ')}
         WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL
         RETURNING ${FOLDER_COLUMNS}`,
        params,
      )
      return { folder: result.rows[0] }
    } catch (err) {
      if (isPgUniqueViolation(err)) return reply.code(409).send({ error: 'folder_exists' })
      throw err
    }
  })

  app.delete('/folders/:id', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const userId = request.user!.id

    const exists = await db.query(
      'SELECT 1 FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
      [id, userId],
    )
    if (!exists.rowCount) return reply.code(404).send({ error: 'not_found' })

    const client = await db.connect()
    try {
      await client.query('BEGIN')
      const tree = `WITH RECURSIVE tree AS (
        SELECT id FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL
        UNION ALL
        SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
        WHERE f.deleted_at IS NULL
      )`
      await client.query(
        `${tree} UPDATE files SET deleted_at = now()
         WHERE owner_id = $2 AND deleted_at IS NULL AND folder_id IN (SELECT id FROM tree)`,
        [id, userId],
      )
      const deleted = await client.query(
        `${tree} UPDATE folders SET deleted_at = now()
         WHERE id IN (SELECT id FROM tree) RETURNING id`,
        [id, userId],
      )
      await client.query('COMMIT')
      await audit(db, {
        userId,
        action: 'folder.delete',
        ip: request.ip,
        metadata: { folderId: id, count: deleted.rowCount },
      })
      return { deleted: deleted.rowCount }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  })
}
