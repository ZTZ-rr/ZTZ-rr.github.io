import type { Db } from '../db/client'

export interface AuditEntry {
  userId?: string | null
  action: string
  ip?: string
  metadata?: Record<string, unknown>
}

/** Best-effort audit trail. Never lets an audit failure break the request. */
export async function audit(db: Db, entry: AuditEntry): Promise<void> {
  try {
    await db.query(
      'INSERT INTO audit_events (user_id, action, ip, metadata) VALUES ($1, $2, $3, $4)',
      [entry.userId ?? null, entry.action, entry.ip ?? null, JSON.stringify(entry.metadata ?? {})],
    )
  } catch (err) {
    console.error('failed to write audit event', err)
  }
}
