import { describe, expect, it } from 'vitest'
import {
  csrfCookieOptions,
  newToken,
  readCookie,
  safeEqual,
  sessionCookieOptions,
  sha256,
} from '../src/lib/session'

describe('session tokens', () => {
  it('generates high-entropy, unique tokens', () => {
    const a = newToken()
    const b = newToken()
    expect(a).not.toBe(b)
    expect(a.length).toBeGreaterThanOrEqual(43)
  })

  it('hashes deterministically without storing the raw token', () => {
    const token = newToken()
    expect(sha256(token)).toBe(sha256(token))
    expect(sha256(token)).not.toContain(token)
    expect(sha256(token)).toHaveLength(64)
  })
})

describe('safeEqual', () => {
  it('compares equal strings', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
  })
  it('rejects different values and lengths', () => {
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('cookie options', () => {
  it('marks the session cookie HttpOnly + SameSite=Lax', () => {
    const opts = sessionCookieOptions({ secure: true, maxAgeSeconds: 60 })
    expect(opts.httpOnly).toBe(true)
    expect(opts.sameSite).toBe('lax')
    expect(opts.secure).toBe(true)
  })

  it('keeps the CSRF cookie readable by the SPA', () => {
    expect(csrfCookieOptions(false).httpOnly).toBe(false)
  })
})

describe('readCookie', () => {
  it('extracts a named cookie', () => {
    expect(readCookie('a=1; vs_session=hello; b=2', 'vs_session')).toBe('hello')
  })
  it('returns undefined when missing or malformed', () => {
    expect(readCookie(undefined, 'vs_session')).toBeUndefined()
    expect(readCookie('a=1', 'vs_session')).toBeUndefined()
    expect(readCookie('novalue; b=2', 'novalue')).toBeUndefined()
  })
})
