import { describe, expect, it } from 'vitest'
import { MemoryRateLimiter } from '../src/lib/rate-limit'

describe('MemoryRateLimiter', () => {
  it('allows up to the limit and blocks afterwards', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    expect((await limiter.hit('login:ip', 2, 60)).allowed).toBe(true)
    expect((await limiter.hit('login:ip', 2, 60)).allowed).toBe(true)
    const blocked = await limiter.hit('login:ip', 2, 60)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBe(60)
  })

  it('resets after the window', async () => {
    let now = 0
    const limiter = new MemoryRateLimiter(() => now)
    await limiter.hit('k', 1, 60)
    expect((await limiter.hit('k', 1, 60)).allowed).toBe(false)
    now = 61_000
    expect((await limiter.hit('k', 1, 60)).allowed).toBe(true)
  })

  it('keeps buckets independent', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    await limiter.hit('a', 1, 60)
    expect((await limiter.hit('b', 1, 60)).allowed).toBe(true)
  })
})
