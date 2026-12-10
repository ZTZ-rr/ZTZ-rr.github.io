import schema from '../../db/schema.sql'
import { loadConfig } from '../config'
import { createDb } from './client'

const MIGRATION_LOCK_ID = 746231

async function main(): Promise<void> {
  const config = loadConfig()
  const db = createDb(config.DATABASE_URL)
  try {
    await db.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID])
    await db.query(schema)
    console.log('database schema is up to date')
  } finally {
    await db.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {})
    await db.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
