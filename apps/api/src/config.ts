import 'dotenv/config'
import { z } from 'zod'

const boolString = (fallback: 'true' | 'false') =>
  z.enum(['true', 'false']).default(fallback)

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  HOST: z.string().default('0.0.0.0'),
  BASE_URL: z.string().url().default('http://localhost:5173'),
  APP_SECRET: z.string().min(16).default('dev-only-insecure-secret-change-me'),

  DATABASE_URL: z
    .string()
    .default('postgres://vaultshell:vaultshell@localhost:5432/vaultshell'),

  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('./data/storage'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('vaultshell'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: boolString('true'),

  REDIS_URL: z.string().optional(),

  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(1024).default(100),
  DEFAULT_QUOTA_BYTES: z.coerce.number().int().positive().default(5 * 1024 ** 3),
  ALLOW_REGISTRATION: boolString('true'),
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),

  SANDBOX_ENABLED: boolString('true'),
  SANDBOX_RUNTIME: z.string().default('runc'),
  SANDBOX_IMAGE: z.string().default('vaultshell/sandbox:latest'),
  SANDBOX_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(300).default(60),
  SANDBOX_MEMORY_MB: z.coerce.number().int().min(128).max(4096).default(512),
  SANDBOX_CPUS: z.coerce.number().positive().max(4).default(1),
  SANDBOX_PIDS: z.coerce.number().int().min(16).max(1024).default(128),
  SANDBOX_WORKSPACE_MB: z.coerce.number().int().min(16).max(2048).default(256),
  SANDBOX_MAX_OUTPUT_KB: z.coerce.number().int().min(64).max(8192).default(1024),
  SANDBOX_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(60).default(900),
  EXECUTION_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),

  TRUST_PROXY: boolString('false'),
})

export type Config = z.infer<typeof schema> & { cookieSecure: boolean }

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.parse(env)
  const cookieSecure =
    parsed.COOKIE_SECURE !== undefined
      ? parsed.COOKIE_SECURE === 'true'
      : parsed.NODE_ENV === 'production'

  if (parsed.NODE_ENV === 'production' && parsed.APP_SECRET.startsWith('dev-only')) {
    throw new Error('APP_SECRET must be set to a strong random value in production')
  }

  return { ...parsed, cookieSecure }
}
