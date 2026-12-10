import Fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import websocket from '@fastify/websocket'
import { z } from 'zod'
import type { AppDeps } from './deps'
import { registerAuthRoutes } from './routes/auth'
import { registerExecutionRoutes } from './routes/executions'
import { registerFileRoutes } from './routes/files'
import { registerFolderRoutes } from './routes/folders'
import { registerShareRoutes } from './routes/shares'

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : { level: config.NODE_ENV === 'production' ? 'info' : 'debug' },
    trustProxy: config.TRUST_PROXY === 'true',
    bodyLimit: Math.max(1_048_576, config.MAX_UPLOAD_MB * 1024 * 1024 + 1024),
  })

  await app.register(cookie)
  await app.register(cors, { origin: config.BASE_URL, credentials: true })
  await app.register(multipart, {
    limits: {
      fileSize: config.MAX_UPLOAD_MB * 1024 * 1024,
      files: 1,
      fields: 10,
    },
  })
  await app.register(websocket, { options: { maxPayload: 1024 * 1024 } })

  // Reject cross-origin state changes even before CSRF token checks.
  app.addHook('onRequest', async (request, reply) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return
    const origin = request.headers.origin
    if (origin && origin !== config.BASE_URL) {
      await reply.code(403).send({ error: 'bad_origin' })
    }
  })

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff')
    reply.header('x-frame-options', 'DENY')
    reply.header('referrer-policy', 'no-referrer')
    return payload
  })

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        error: 'validation_error',
        issues: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      })
    }
    const known = error as { code?: string; statusCode?: number; message?: string }
    if (known.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: 'file_too_large' })
    }
    if (known.statusCode && known.statusCode < 500) {
      return reply.code(known.statusCode).send({ error: known.message })
    }
    request.log.error(error)
    return reply.code(500).send({ error: 'internal_error' })
  })

  await app.register(
    async (api) => {
      api.get('/health', async () => ({ ok: true }))
      registerAuthRoutes(api, deps)
      registerFolderRoutes(api, deps)
      registerFileRoutes(api, deps)
      registerShareRoutes(api, deps)
      registerExecutionRoutes(api, deps)
    },
    { prefix: '/api' },
  )

  return app
}
