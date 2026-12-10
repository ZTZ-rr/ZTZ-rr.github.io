import { describe, expect, it } from 'vitest'
import { safeJoin, sanitizeFilename, storageKey } from '../src/lib/paths'

describe('sanitizeFilename', () => {
  it('strips path separators and traversal segments', () => {
    expect(sanitizeFilename('../../etc/passwd')).not.toContain('/')
    expect(sanitizeFilename('..\\..\\windows\\system32')).not.toContain('\\')
    expect(sanitizeFilename('../..')).toBe('unnamed')
    expect(sanitizeFilename('.')).toBe('unnamed')
    expect(sanitizeFilename('')).toBe('unnamed')
  })

  it('removes control characters and null bytes', () => {
    expect(sanitizeFilename('evil\u0000name.txt')).toBe('evilname.txt')
    expect(sanitizeFilename('a\u001fb.txt')).toBe('ab.txt')
  })

  it('caps length', () => {
    expect(sanitizeFilename('x'.repeat(500)).length).toBe(200)
  })

  it('keeps normal names', () => {
    expect(sanitizeFilename('report 2026.pdf')).toBe('report 2026.pdf')
  })
})

describe('safeJoin', () => {
  it('allows paths inside the root', () => {
    const joined = safeJoin('/data/storage', 'owner/file/v1')
    expect(joined).toContain('owner')
  })

  it('rejects traversal outside the root', () => {
    expect(() => safeJoin('/data/storage', '../secrets')).toThrow(/escapes/)
    expect(() => safeJoin('/data/storage', '../../etc/passwd')).toThrow(/escapes/)
    expect(() => safeJoin('C:\\data', '..\\..\\windows')).toThrow(/escapes/)
  })
})

describe('storageKey', () => {
  it('namespaces by owner and version', () => {
    expect(storageKey('user-1', 'file-1', 3)).toBe('user-1/file-1/v3')
  })
})
