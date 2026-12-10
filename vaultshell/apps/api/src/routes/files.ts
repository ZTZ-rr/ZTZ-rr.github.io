import { createHash, randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppDeps } from '../deps'
import type { Db } from '../db/client'
import { audit } from '../lib/audit'
import { isFileTooLarge } from '../lib/errors'
import { contentDisposition } from '../lib/http'
import { sanitizeFilename, storageKey } from '../lib/paths'
import { rateLimit } from '../lib/rate-limit'
import { scanWithClamav, sniffMime } from '../lib/scanner'
import { createAuthGuards } from '../plugins/auth'

const idParams = z.object({ id: z.string().uuid() })
const versionParams = z.object({ id: z.string().uuid(), version: z.coerce.number().int().positive() })
const listQuery = z.object({
  folderId: z.string().uuid().optional(),
  trash: z.enum(['1', 'true']).optional(),
})
const patchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  folderId: z.string().uuid().nullable().optional(),
})
const contentSchema = z.object({ content: z.string().max(1_000_000) })

interface FileRow {
  id: string
  owner_id: string
  folder_id: string | null
  name: string
  mime: string
  size: string
  storage_key: string
  checksum: string | null
  version: number
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
}

const FILE_COLUMNS =
  'id, folder_id AS "folderId", name, mime, size, version, created_at AS "createdAt", updated_at AS "updatedAt"'

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.json', '.yaml', '.yml', '.toml', '.ini', '.csv', '.tsv',
  '.log', '.xml', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.sh', '.bash',
  '.css', '.sql', '.go', '.rs', '.java', '.c', '.h', '.cpp', '.rb', '.php',
])

function isTextPreviewable(name: string, mime: string): boolean {
  if (mime.startsWith('text/')) return true
  if (['application/json', 'application/xml', 'application/javascript'].includes(mime)) return true
  const dot = name.lastIndexOf('.')
  return dot !== -1 && TEXT_EXTENSIONS.has(name.slice(dot).toLowerCase())
}

async function getOwnedFile(
  db: Db,
  ownerId: string,
  fileId: string,
  includeDeleted = false,
): Promise<FileRow | null> {
  const result = await db.query<FileRow>(
    `SELECT * FROM files WHERE id = $1 AND owner_id = $2${includeDeleted ? '' : ' AND deleted_at IS NULL'}`,
    [fileId, ownerId],
  )
  return result.rows[0] ?? null
}

export function registerFileRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { db, config, storage, limiter } = deps
  const { authenticate, csrf } = createAuthGuards(db, config)
  const uploadLimit = rateLimit(limiter, 'upload', 30, 10 * 60)
  const writeLimit = rateLimit(limiter, 'file-write', 120, 10 * 60)

  app.get('/files', { preHandler: [authenticate] }, async (request) => {
    const query = listQuery.parse(request.query)
    const userId = request.user!.id
    const params: unknown[] = [userId]
    let sql = `SELECT ${FILE_COLUMNS} FROM files WHERE owner_id = $1`

    if (query.trash) {
      sql += ' AND deleted_at IS NOT NULL'
    } else {
      sql += ' AND deleted_at IS NULL'
      if (query.folderId) {
        params.push(query.folderId)
        sql += ` AND folder_id = $${params.length}`
      }
    }
    sql += ' ORDER BY lower(name)'

    const result = await db.query(sql, params)
    return { files: result.rows }
  })

  app.post('/files', { preHandler: [authenticate, csrf, uploadLimit] }, async (request, reply) => {
    const user = request.user!
    let part
    try {
      part = await request.file()
    } catch (err) {
      if (isFileTooLarge(err)) return reply.code(413).send({ error: 'file_too_large' })
      throw err
    }
    if (!part) return reply.code(400).send({ error: 'file_required' })

    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const chunk of part.file) {
        size += chunk.length
        chunks.push(chunk as Buffer)
      }
    } catch (err) {
      if (isFileTooLarge(err)) return reply.code(413).send({ error: 'file_too_large' })
      throw err
    }
    const data = Buffer.concat(chunks)

    const rawFolder = part.fields.folderId
    const folderField = Array.isArray(rawFolder) ? rawFolder[0] : rawFolder
    const folderValue =
      folderField && 'value' in folderField ? folderField.value : undefined
    let folderId: string | null = null
    if (folderValue !== undefined && folderValue !== '') {
      const parsed = z.string().uuid().safeParse(String(folderValue))
      if (!parsed.success) return reply.code(400).send({ error: 'invalid_folder' })
      folderId = parsed.data
      const folder = await db.query(
        'SELECT 1 FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
        [folderId, user.id],
      )
      if (!folder.rowCount) return reply.code(404).send({ error: 'folder_not_found' })
    }

    const usage = await db.query<{ used: string }>(
      `SELECT (
         COALESCE((SELECT SUM(size) FROM files WHERE owner_id = $1 AND deleted_at IS NULL), 0) +
         COALESCE((SELECT SUM(v.size) FROM file_versions v JOIN files f ON f.id = v.file_id WHERE f.owner_id = $1), 0)
       )::text AS used`,
      [user.id],
    )
    const used = BigInt(usage.rows[0]?.used ?? '0')
    if (used + BigInt(size) > BigInt(user.quotaBytes)) {
      return reply.code(413).send({ error: 'quota_exceeded' })
    }

    if (config.CLAMAV_HOST) {
      const scan = await scanWithClamav(data, config.CLAMAV_HOST, config.CLAMAV_PORT)
      if (scan === 'error') return reply.code(503).send({ error: 'scan_unavailable' })
      if (scan === 'infected') {
        await audit(db, { userId: user.id, action: 'file.malware_detected', ip: request.ip })
        return reply.code(400).send({ error: 'malware_detected' })
      }
    }

    const id = randomUUID()
    const name = sanitizeFilename(part.filename || 'unnamed')
    const mime = sniffMime(data) ?? 'application/octet-stream'
    const key = storageKey(user.id, id, 1)
    const checksum = createHash('sha256').update(data).digest('hex')

    await storage.put(key, data, mime)
    try {
      const result = await db.query(
        `INSERT INTO files (id, owner_id, folder_id, name, mime, size, storage_key, checksum, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
         RETURNING ${FILE_COLUMNS}`,
        [id, user.id, folderId, name, mime, size, key, checksum],
      )
      await audit(db, {
        userId: user.id,
        action: 'file.upload',
        ip: request.ip,
        metadata: { fileId: id, size },
      })
      return reply.code(201).send({ file: result.rows[0] })
    } catch (err) {
      await storage.delete(key).catch(() => {})
      throw err
    }
  })

  app.get('/files/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const file = await getOwnedFile(db, request.user!.id, id, true)
    if (!file) return reply.code(404).send({ error: 'not_found' })
    const versions = await db.query(
      `SELECT id, version, size, mime, created_at AS "createdAt"
       FROM file_versions WHERE file_id = $1 ORDER BY version DESC`,
      [id],
    )
    return {
      file: {
        id: file.id,
        folderId: file.folder_id,
        name: file.name,
        mime: file.mime,
        size: file.size,
        version: file.version,
        createdAt: file.created_at,
        updatedAt: file.updated_at,
        deletedAt: file.deleted_at,
      },
      versions: versions.rows,
    }
  })

  app.patch('/files/:id', { preHandler: [authenticate, csrf, writeLimit] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const body = patchSchema.parse(request.body)
    const userId = request.user!.id

    const existing = await getOwnedFile(db, userId, id)
    if (!existing) return reply.code(404).send({ error: 'not_found' })

    if (body.folderId) {
      const folder = await db.query(
        'SELECT 1 FROM folders WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
        [body.folderId, userId],
      )
      if (!folder.rowCount) return reply.code(404).send({ error: 'folder_not_found' })
    }

    const sets = ['updated_at = now()']
    const params: unknown[] = [id, userId]
    if (body.name !== undefined) {
      params.push(sanitizeFilename(body.name))
      sets.push(`name = $${params.length}`)
    }
    if (body.folderId !== undefined) {
      params.push(body.folderId)
      sets.push(`folder_id = $${params.length}`)
    }

    const result = await db.query(
      `UPDATE files SET ${sets.join(', ')}
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL
       RETURNING ${FILE_COLUMNS}`,
      params,
    )
    return { file: result.rows[0] }
  })

  app.delete('/files/:id', { preHandler: [authenticate, csrf, writeLimit] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const result = await db.query(
      'UPDATE files SET deleted_at = now() WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL RETURNING id',
      [id, request.user!.id],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'not_found' })
    await audit(db, { userId: request.user!.id, action: 'file.trash', ip: request.ip, metadata: { fileId: id } })
    return { ok: true }
  })

  app.post('/files/:id/restore', { preHandler: [authenticate, csrf, writeLimit] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const result = await db.query(
      `UPDATE files SET deleted_at = NULL,
         folder_id = CASE
           WHEN folder_id IN (SELECT id FROM folders WHERE owner_id = $2 AND deleted_at IS NULL) THEN folder_id
           ELSE NULL
         END
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NOT NULL
       RETURNING ${FILE_COLUMNS}`,
      [id, request.user!.id],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'not_found' })
    return { file: result.rows[0] }
  })

  app.delete('/files/:id/purge', { preHandler: [authenticate, csrf, writeLimit] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const userId = request.user!.id
    const file = await getOwnedFile(db, userId, id, true)
    if (!file) return reply.code(404).send({ error: 'not_found' })

    const versions = await db.query<{ storage_key: string }>(
      'SELECT storage_key FROM file_versions WHERE file_id = $1',
      [id],
    )
    const keys = [file.storage_key, ...versions.rows.map((v) => v.storage_key)]
    await Promise.allSettled(keys.map((key) => storage.delete(key)))
    await db.query('DELETE FROM files WHERE id = $1 AND owner_id = $2', [id, userId])
    await audit(db, { userId, action: 'file.purge', ip: request.ip, metadata: { fileId: id } })
    return { ok: true }
  })

  app.get('/files/:id/content', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const file = await getOwnedFile(db, request.user!.id, id)
    if (!file) return reply.code(404).send({ error: 'not_found' })

    if (storage.signedUrl) {
      const url = await storage.signedUrl(file.storage_key, 300)
      return reply.redirect(url)
    }
    const stream = await storage.getStream(file.storage_key)
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', contentDisposition(file.name))
      .header('x-content-type-options', 'nosniff')
      .send(stream)
  })

  app.get('/files/:id/preview', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const file = await getOwnedFile(db, request.user!.id, id)
    if (!file) return reply.code(404).send({ error: 'not_found' })
    if (Number(file.size) > 256 * 1024) return reply.code(413).send({ error: 'too_large_to_preview' })
    if (!isTextPreviewable(file.name, file.mime)) return reply.code(415).send({ error: 'not_text' })

    const data = await storage.getBuffer(file.storage_key)
    return { content: data.toString('utf8'), name: file.name, version: file.version }
  })

  app.put('/files/:id/content', { preHandler: [authenticate, csrf, writeLimit] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const { content } = contentSchema.parse(request.body)
    const userId = request.user!.id
    const data = Buffer.from(content, 'utf8')

    const client = await db.connect()
    let nextKey: string | undefined
    try {
      await client.query('BEGIN')
      const result = await client.query<FileRow>(
        'SELECT * FROM files WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL FOR UPDATE',
        [id, userId],
      )
      const file = result.rows[0]
      if (!file) {
        await client.query('ROLLBACK')
        return reply.code(404).send({ error: 'not_found' })
      }
      const nextVersion = file.version + 1
      nextKey = storageKey(userId, file.id, nextVersion)
      await storage.put(nextKey, data, 'text/plain; charset=utf-8')
      await client.query(
        `INSERT INTO file_versions (file_id, version, storage_key, size, mime)
         VALUES ($1, $2, $3, $4, $5)`,
        [file.id, file.version, file.storage_key, file.size, file.mime],
      )
      const updated = await client.query(
        `UPDATE files SET storage_key = $1, version = $2, size = $3, mime = $4, updated_at = now()
         WHERE id = $5 RETURNING ${FILE_COLUMNS}`,
        [nextKey, nextVersion, data.length, 'text/plain; charset=utf-8', file.id],
      )
      await client.query('COMMIT')
      return { file: updated.rows[0] }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      if (nextKey) await storage.delete(nextKey).catch(() => {})
      throw err
    } finally {
      client.release()
    }
  })

  app.get('/files/:id/versions', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const file = await getOwnedFile(db, request.user!.id, id, true)
    if (!file) return reply.code(404).send({ error: 'not_found' })
    const versions = await db.query(
      `SELECT id, version, size, mime, created_at AS "createdAt"
       FROM file_versions WHERE file_id = $1 ORDER BY version DESC`,
      [id],
    )
    return { versions: versions.rows }
  })

  app.get('/files/:id/versions/:version/content', { preHandler: [authenticate] }, async (request, reply) => {
    const { id, version } = versionParams.parse(request.params)
    const file = await getOwnedFile(db, request.user!.id, id, true)
    if (!file) return reply.code(404).send({ error: 'not_found' })
    const row = await db.query<{ storage_key: string }>(
      'SELECT storage_key FROM file_versions WHERE file_id = $1 AND version = $2',
      [id, version],
    )
    const stored = row.rows[0]
    if (!stored) return reply.code(404).send({ error: 'not_found' })

    const stream = await storage.getStream(stored.storage_key)
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', contentDisposition(`${file.name}.v${version}`))
      .send(stream)
  })
}
