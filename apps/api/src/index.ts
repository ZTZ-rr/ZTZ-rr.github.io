import { buildApp } from './app'
import { loadConfig } from './config'
import { createDb } from './db/client'
import { createRateLimiter } from './lib/rate-limit'
import { createStorage } from './lib/storage'
import { DockerSandbox } from './sandbox/docker'
import type { SandboxManager } from './sandbox/types'

async function main(): Promise<void> {
  const config = loadConfig()
  const db = createDb(config.DATABASE_URL)
  const storage = createStorage(config)
  const limiter = await createRateLimiter(config.REDIS_URL)

  let sandbox: SandboxManager | null = null
  if (config.SANDBOX_ENABLED === 'true') {
    const docker = new DockerSandbox(config)
    if (await docker.available()) {
      const cleaned = await docker.cleanupStale()
      if (cleaned > 0) console.log(`removed ${cleaned} stale sandbox container(s)`)
      sandbox = docker
    } else {
      console.warn('sandbox disabled: Docker daemon is not reachable')
    }
  }

  const app = await buildApp({ config, db, storage, limiter, sandbox })

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`received ${signal}, shutting down`)
    await app.close()
    await db.end()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))

  await app.listen({ port: config.PORT, host: config.HOST })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
