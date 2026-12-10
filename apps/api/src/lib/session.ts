import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE = 'vs_session'
export const CSRF_COOKIE = 'vs_csrf'

export function newToken(): string {
  return randomBytes(32).toString('base64url')
}

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

/** Constant-time string comparison that tolerates differing lengths. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export interface CookieOptions {
  httpOnly: boolean
  secure: boolean
  sameSite: 'lax' | 'strict'
  path: string
  maxAge?: number
}

export function sessionCookieOptions(opts: {
  secure: boolean
  maxAgeSeconds: number
}): CookieOptions {
  return {
    httpOnly: true,
    secure: opts.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: opts.maxAgeSeconds,
  }
}

export function csrfCookieOptions(secure: boolean): CookieOptions {
  return {
    // Readable by the SPA on purpose: double-submit token.
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
  }
}

/** Minimal cookie-header parser, used for WebSocket upgrades where plugins may not run. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    const key = part.slice(0, index).trim()
    if (key === name) return decodeURIComponent(part.slice(index + 1).trim())
  }
  return undefined
}
