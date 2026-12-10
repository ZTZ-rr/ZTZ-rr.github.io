import { createHmac } from 'node:crypto'
import { safeEqual } from './session'

export interface ShareState {
  expires_at: Date | null
  revoked_at: Date | null
}

export function shareIsActive(share: ShareState, now: Date = new Date()): boolean {
  if (share.revoked_at) return false
  if (share.expires_at && share.expires_at.getTime() <= now.getTime()) return false
  return true
}

/**
 * Short-lived stateless token proving a share password was verified.
 * Format: `<shareId>.<expiresAtUnix>.<hmac>`.
 */
export function createUnlockToken(
  secret: string,
  shareId: string,
  ttlSeconds: number,
  nowMs: number = Date.now(),
): string {
  const expires = Math.floor(nowMs / 1000) + ttlSeconds
  const payload = `${shareId}.${expires}`
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function verifyUnlockToken(
  secret: string,
  shareId: string,
  token: string,
  nowMs: number = Date.now(),
): boolean {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [tokenShareId, expiresRaw, signature] = parts as [string, string, string]
  if (tokenShareId !== shareId) return false
  const expires = Number(expiresRaw)
  if (!Number.isFinite(expires) || expires * 1000 <= nowMs) return false
  const expected = createHmac('sha256', secret)
    .update(`${tokenShareId}.${expiresRaw}`)
    .digest('base64url')
  return safeEqual(signature, expected)
}
