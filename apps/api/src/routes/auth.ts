import type { FastifyInstance } from 'fastify'
import * as OTPAuth from 'otpauth'
import { z } from 'zod'
import type { AppDeps } from '../deps'
import { audit } from '../lib/audit'
import { hashPassword, passwordIssues, verifyPassword } from '../lib/password'
import { rateLimit } from '../lib/rate-limit'
import { SESSION_COOKIE, sha256 } from '../lib/session'
import {
  clearAuthCookies,
  createAuthGuards,
  createSession,
  setAuthCookies,
} from '../plugins/auth'

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
  displayName: z.string().trim().min(1).max(80),
})

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
  totp: z.string().regex(/^\d{6}$/).optional(),
})

const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) })

interface LoginRow {
  id: string
  email: string
  display_name: string
  password_hash: string
  totp_enabled: boolean
  totp_secret: string | null
  quota_bytes: string
}

function makeTotp(secretBase32: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: 'Vaultshell',
    label: 'Vaultshell',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  })
}

function verifyTotp(secretBase32: string, code: string): boolean {
  return makeTotp(secretBase32).validate({ token: code, window: 1 }) !== null
}

export function registerAuthRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { db, config, limiter } = deps
  const { authenticate, csrf } = createAuthGuards(db, config)
  const authLimit = rateLimit(limiter, 'auth', 10, 15 * 60)

  app.post('/auth/register', { preHandler: [authLimit] }, async (request, reply) => {
    if (config.ALLOW_REGISTRATION !== 'true') {
      return reply.code(403).send({ error: 'registration_disabled' })
    }
    const body = registerSchema.parse(request.body)
    const issues = passwordIssues(body.password)
    if (issues.length > 0) {
      return reply.code(400).send({ error: 'weak_password', issues })
    }

    const existing = await db.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [body.email])
    if (existing.rowCount) return reply.code(409).send({ error: 'email_taken' })

    const passwordHash = await hashPassword(body.password)
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name, quota_bytes)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [body.email, passwordHash, body.displayName, config.DEFAULT_QUOTA_BYTES],
    )
    const userId = inserted.rows[0]!.id
    const session = await createSession(
      db,
      userId,
      { ip: request.ip, userAgent: request.headers['user-agent'] },
      config,
    )
    setAuthCookies(reply, session, config)
    await audit(db, { userId, action: 'auth.register', ip: request.ip })
    return reply.code(201).send({
      user: { id: userId, email: body.email, displayName: body.displayName },
    })
  })

  app.post('/auth/login', { preHandler: [authLimit] }, async (request, reply) => {
    const body = loginSchema.parse(request.body)

    const emailLimit = await limiter.hit(`login-email:${body.email.toLowerCase()}`, 10, 15 * 60)
    if (!emailLimit.allowed) return reply.code(429).send({ error: 'rate_limited' })

    const result = await db.query<LoginRow>(
      `SELECT id, email, display_name, password_hash, totp_enabled, totp_secret, quota_bytes
       FROM users WHERE lower(email) = lower($1)`,
      [body.email],
    )
    const row = result.rows[0]

    // Burn comparable time when the account does not exist.
    if (!row) await hashPassword(body.password)

    if (!row || !(await verifyPassword(row.password_hash, body.password))) {
      await audit(db, { userId: row?.id ?? null, action: 'auth.login_failed', ip: request.ip })
      return reply.code(401).send({ error: 'invalid_credentials' })
    }

    if (row.totp_enabled) {
      if (!body.totp) return reply.code(401).send({ error: 'totp_required' })
      if (!row.totp_secret || !verifyTotp(row.totp_secret, body.totp)) {
        return reply.code(401).send({ error: 'invalid_totp' })
      }
    }

    const session = await createSession(
      db,
      row.id,
      { ip: request.ip, userAgent: request.headers['user-agent'] },
      config,
    )
    setAuthCookies(reply, session, config)
    await audit(db, { userId: row.id, action: 'auth.login', ip: request.ip })
    return reply.send({
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        quotaBytes: Number(row.quota_bytes),
        totpEnabled: row.totp_enabled,
      },
    })
  })

  app.post('/auth/logout', { preHandler: [csrf] }, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE]
    if (token) {
      await db.query('UPDATE sessions SET revoked_at = now() WHERE token_hash = $1', [sha256(token)])
    }
    clearAuthCookies(reply)
    return reply.send({ ok: true })
  })

  app.get('/auth/me', { preHandler: [authenticate] }, async (request) => {
    return { user: request.user }
  })

  app.post('/auth/2fa/setup', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const secret = new OTPAuth.Secret({ size: 20 })
    await db.query('UPDATE users SET totp_secret = $1, updated_at = now() WHERE id = $2', [
      secret.base32,
      request.user!.id,
    ])
    return reply.send({
      secret: secret.base32,
      otpauthUrl: makeTotp(secret.base32).toString(),
    })
  })

  app.post('/auth/2fa/enable', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const { code } = totpCodeSchema.parse(request.body)
    const result = await db.query<{ totp_secret: string | null }>(
      'SELECT totp_secret FROM users WHERE id = $1',
      [request.user!.id],
    )
    const secret = result.rows[0]?.totp_secret
    if (!secret) return reply.code(400).send({ error: 'totp_not_setup' })
    if (!verifyTotp(secret, code)) return reply.code(400).send({ error: 'invalid_totp' })
    await db.query('UPDATE users SET totp_enabled = true, updated_at = now() WHERE id = $1', [
      request.user!.id,
    ])
    return reply.send({ ok: true })
  })

  app.post('/auth/2fa/disable', { preHandler: [authenticate, csrf] }, async (request, reply) => {
    const { code } = totpCodeSchema.parse(request.body)
    const result = await db.query<{ totp_secret: string | null; totp_enabled: boolean }>(
      'SELECT totp_secret, totp_enabled FROM users WHERE id = $1',
      [request.user!.id],
    )
    const row = result.rows[0]
    if (!row?.totp_enabled || !row.totp_secret) {
      return reply.code(400).send({ error: 'totp_not_enabled' })
    }
    if (!verifyTotp(row.totp_secret, code)) return reply.code(400).send({ error: 'invalid_totp' })
    await db.query(
      'UPDATE users SET totp_enabled = false, totp_secret = NULL, updated_at = now() WHERE id = $1',
      [request.user!.id],
    )
    return reply.send({ ok: true })
  })
}
