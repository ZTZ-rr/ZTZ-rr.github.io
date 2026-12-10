import type { FastifyReply, FastifyRequest } from 'fastify'

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export interface RateLimiter {
  hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>
}

interface Bucket {
  count: number
  resetAt: number
}

/** Single-instance limiter. Use RedisRateLimiter when running more than one API. */
export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  constructor(private readonly now: () => number = Date.now) {}

  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const now = this.now()
    let bucket = this.buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowSeconds * 1000 }
      this.buckets.set(key, bucket)
    }
    bucket.count += 1

    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets) {
        if (b.resetAt <= now) this.buckets.delete(k)
      }
    }

    return {
      allowed: bucket.count <= limit,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    }
  }
}

interface RedisLike {
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<number>
  ttl(key: string): Promise<number>
}

export class RedisRateLimiter implements RateLimiter {
  constructor(private readonly redis: RedisLike) {}

  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const redisKey = `rl:${key}`
    const count = await this.redis.incr(redisKey)
    if (count === 1) await this.redis.expire(redisKey, windowSeconds)
    const ttl = await this.redis.ttl(redisKey)
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: Math.max(1, ttl),
    }
  }
}

export async function createRateLimiter(redisUrl?: string): Promise<RateLimiter> {
  if (!redisUrl) return new MemoryRateLimiter()
  const { default: Redis } = await import('ioredis')
  const client = new Redis(redisUrl, { maxRetriesPerRequest: 2 })
  return new RedisRateLimiter(client)
}

/** Fastify preHandler enforcing a bucket for the current user (or IP). */
export function rateLimit(
  limiter: RateLimiter,
  bucket: string,
  limit: number,
  windowSeconds: number,
) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const identity = request.user?.id ?? request.ip
    const result = await limiter.hit(`${bucket}:${identity}`, limit, windowSeconds)
    reply.header('x-ratelimit-remaining', result.remaining)
    if (!result.allowed) {
      reply.header('retry-after', result.retryAfterSeconds)
      await reply.code(429).send({ error: 'rate_limited' })
    }
  }
}
