import { Algorithm, hash, verify } from '@node-rs/argon2'

// OWASP-recommended Argon2id baseline: 19 MiB, 2 iterations, 1 lane.
const ARGON_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON_OPTIONS)
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password, ARGON_OPTIONS)
  } catch {
    return false
  }
}

/** Returns a list of human-readable policy violations (empty = acceptable). */
export function passwordIssues(password: string): string[] {
  const issues: string[] = []
  if (password.length < 10) issues.push('must be at least 10 characters')
  if (password.length > 128) issues.push('must be at most 128 characters')
  if (!/[a-zA-Z]/.test(password)) issues.push('must contain a letter')
  if (!/\d/.test(password)) issues.push('must contain a digit')
  return issues
}
