import { describe, expect, it } from 'vitest'
import { createUnlockToken, shareIsActive, verifyUnlockToken } from '../src/lib/share'

const SECRET = 'test-secret-value-1234567890'
const SHARE = '11111111-1111-4111-8111-111111111111'

describe('shareIsActive', () => {
  const now = new Date('2026-01-01T12:00:00Z')

  it('accepts a share without expiry', () => {
    expect(shareIsActive({ expires_at: null, revoked_at: null }, now)).toBe(true)
  })
  it('accepts a share before expiry', () => {
    expect(
      shareIsActive({ expires_at: new Date('2026-01-02T00:00:00Z'), revoked_at: null }, now),
    ).toBe(true)
  })
  it('rejects expired or revoked shares', () => {
    expect(
      shareIsActive({ expires_at: new Date('2025-12-31T00:00:00Z'), revoked_at: null }, now),
    ).toBe(false)
    expect(shareIsActive({ expires_at: null, revoked_at: now }, now)).toBe(false)
  })
})

describe('unlock tokens', () => {
  it('round-trips for the right share', () => {
    const token = createUnlockToken(SECRET, SHARE, 300)
    expect(verifyUnlockToken(SECRET, SHARE, token)).toBe(true)
  })
  it('rejects a different share', () => {
    const token = createUnlockToken(SECRET, SHARE, 300)
    expect(verifyUnlockToken(SECRET, '22222222-2222-4222-8222-222222222222', token)).toBe(false)
  })
  it('rejects a different secret', () => {
    const token = createUnlockToken(SECRET, SHARE, 300)
    expect(verifyUnlockToken('another-secret-value-000', SHARE, token)).toBe(false)
  })
  it('rejects tampered tokens', () => {
    const token = createUnlockToken(SECRET, SHARE, 300)
    const [id, exp, sig] = token.split('.') as [string, string, string]
    expect(verifyUnlockToken(SECRET, SHARE, `${id}.${Number(exp) + 999}.${sig}`)).toBe(false)
    expect(verifyUnlockToken(SECRET, SHARE, `${id}.${exp}.${sig.slice(0, -2)}xx`)).toBe(false)
    expect(verifyUnlockToken(SECRET, SHARE, 'not-a-token')).toBe(false)
  })
  it('rejects expired tokens', () => {
    const token = createUnlockToken(SECRET, SHARE, 60)
    expect(verifyUnlockToken(SECRET, SHARE, token, Date.now() + 120_000)).toBe(false)
  })
})
