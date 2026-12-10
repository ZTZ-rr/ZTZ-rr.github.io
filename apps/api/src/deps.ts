import type { Config } from './config'
import type { Db } from './db/client'
import type { RateLimiter } from './lib/rate-limit'
import type { StorageDriver } from './lib/storage/types'
import type { SandboxManager } from './sandbox/types'

export interface AppDeps {
  config: Config
  db: Db
  storage: StorageDriver
  limiter: RateLimiter
  sandbox: SandboxManager | null
}
