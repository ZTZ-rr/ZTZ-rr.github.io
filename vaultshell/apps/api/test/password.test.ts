import { describe, expect, it } from 'vitest'
import { hashPassword, passwordIssues, verifyPassword } from '../src/lib/password'

describe('password policy', () => {
  it('accepts a reasonable password', () => {
    expect(passwordIssues('correct horse 42')).toEqual([])
  })
  it('rejects short, letter-only and digit-only passwords', () => {
    expect(passwordIssues('short1')).toContain('must be at least 10 characters')
    expect(passwordIssues('onlyletters')).toContain('must contain a digit')
    expect(passwordIssues('1234567890')).toContain('must contain a letter')
  })
})

describe('Argon2id hashing', () => {
  it('hashes and verifies without storing plaintext', async () => {
    const hash = await hashPassword('correct horse 42')
    expect(hash).not.toContain('correct horse 42')
    expect(hash.startsWith('$argon2id$')).toBe(true)
    expect(await verifyPassword(hash, 'correct horse 42')).toBe(true)
    expect(await verifyPassword(hash, 'wrong password')).toBe(false)
  })

  it('returns false for malformed hashes instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'whatever')).toBe(false)
  })
})
