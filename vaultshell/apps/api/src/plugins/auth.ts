import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Config } from '../config'
import type { Db } from '../db/client'
import {
  CSRF_COOKIE,
  SESSION_COOKIE,
  csrfCookieOptions,
  newToken,
  safeEqual,
  sessionCookieOptions,
  sha256,
} from '../lib/session'

export interface AuthUser {
  id: string
  email: string
  displayName: string
  quotaBytes: number
  totpEnabled: boolean
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser
  }
}

interface UserRow {
  id: string
  email: string
  display_name: string
  quota_bytes: string
  totp_enabled: boolean
}

export async function findSessionUser(db: Db, token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null
  const result = await db.query<UserRow>(
    `SELECT u.id, u.email, u.display_name, u.quota_bytes, u.totp_enabled
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > now()`,
    [sha256(token)],
  )
  const row = result.rows[0]
  if (!row) return null
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    quotaBytes: Number(row.quota_bytes),
    totpEnabled: row.totp_enabled,
  }
}

export interface SessionTokens {
  token: string
  csrf: string
  expiresAt: Date
}

export async function createSession(
  db: Db,
  userId: string,
  meta: { ip?: string; userAgent?: string },
  config: Config,
): Promise<SessionTokens> {
  const token = newToken()
  const csrf = newToken()
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_DAYS * 86_400_000)
  await db.query(
    'INSERT INTO sessions (user_id, token_hash, expires_at, ip, user_agent) VALUES ($1, $2, $3, $4, $5)',
    [userId, sha256(token), expiresAt, meta.ip ?? null, meta.userAgent ?? null],
  )
  return { token, csrf, expiresAt }
}

export function setAuthCookies(reply: FastifyReply, session: SessionTokens, config: Config): void {
  const maxAgeSeconds = Math.max(
    0,
    Math.floor((session.expiresAt.getTime() - Date.now()) / 1000),
  )
  reply.setCookie(
    SESSION_COOKIE,
    session.token,
    sessionCookieOptions({ secure: config.cookieSecure, maxAgeSeconds }),
  )
  reply.setCookie(CSRF_COOKIE, session.csrf, csrfCookieOptions(config.cookieSecure))
}

export function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' })
  reply.clearCookie(CSRF_COOKIE, { path: '/' })
}

export function createAuthGuards(db: Db, config: Config) {
  const authenticate = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const user = await findSessionUser(db, request.cookies[SESSION_COOKIE])
    if (!user) {
      await reply.code(401).send({ error: 'unauthorized' })
      return
    }
    request.user = user
  }

  // Double-submit CSRF check for cookie-authenticated mutations.
  const csrf = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return
    const cookie = request.cookies[CSRF_COOKIE]
    const header = request.headers['x-csrf-token']
    if (!cookie || typeof header !== 'string' || !safeEqual(cookie, header)) {
      await reply.code(403).send({ error: 'csrf' })
      return
    }
    const origin = request.headers.origin
    if (origin && origin !== config.BASE_URL) {
      await reply.code(403).send({ error: 'bad_origin' })
    }
  }

  return { authenticate, csrf }
}
