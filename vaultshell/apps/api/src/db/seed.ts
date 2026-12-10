import { randomBytes } from 'node:crypto'
import { loadConfig } from '../config'
import { hashPassword } from '../lib/password'
import { createDb } from './client'

async function main(): Promise<void> {
  const config = loadConfig()
  if (config.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') {
    throw new Error('refusing to seed a production database (set ALLOW_SEED=true to override)')
  }

  const email = process.env.SEED_EMAIL ?? 'demo@vaultshell.local'
  const password = process.env.SEED_PASSWORD ?? randomBytes(9).toString('base64url')
  const db = createDb(config.DATABASE_URL)

  try {
    const existing = await db.query('SELECT id FROM users WHERE lower(email) = lower($1)', [email])
    if (existing.rowCount) {
      console.log(`user ${email} already exists; nothing to do`)
      return
    }
    const hash = await hashPassword(password)
    await db.query(
      'INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3)',
      [email, hash, 'Demo User'],
    )
    console.log(`created ${email} with password: ${password}`)
  } finally {
    await db.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
