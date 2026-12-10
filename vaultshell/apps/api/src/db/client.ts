import pg from 'pg'

export type Db = pg.Pool
export type DbClient = pg.PoolClient

export function createDb(connectionString: string): Db {
  return new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  })
}
