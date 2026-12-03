import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  SIGNUP_RATE_LIMIT_MAX,
  SIGNUP_RATE_LIMIT_WINDOW_MS,
  createSignupRateLimiter,
  signupSourceKey,
} from '@/modules/identity/signup-rate-limit'

// @req FR-120 — the shared signup address budget remains a compensating control
//   for the enumeration a distinguishable "email taken" answer permits.
// @spec SEC-008, ADR-058
// @tested tests/unit/fr120-signup-rate-limit.test.js

const headers = (entries = {}) => new Headers(entries)
const trustOneProxy = { ZURI_TRUSTED_PROXY_HOPS: '1' }

function createRateLimitDB() {
  const rows = new Map()
  return {
    rows,
    rateLimitBucket: {
      async findUnique({ where: { key } }) {
        const row = rows.get(key)
        return row ? { ...row, windowStart: new Date(row.windowStart) } : null
      },
      async create({ data }) {
        if (rows.has(data.key)) {
          throw Object.assign(new Error('unique constraint'), {
            name: 'PrismaClientKnownRequestError',
            code: 'P2002',
          })
        }
        const row = { ...data, windowStart: new Date(data.windowStart) }
        rows.set(data.key, row)
        return { ...row }
      },
      async updateMany({ where, data }) {
        const row = rows.get(where.key)
        if (!row || row.count !== where.count || row.windowStart.getTime() !== where.windowStart.getTime()) {
          return { count: 0 }
        }
        Object.assign(row, data)
        return { count: 1 }
      },
      async deleteMany({ where }) {
        let count = 0
        for (const [key, row] of rows) {
          if (key.startsWith(where.key.startsWith) && row.windowStart.getTime() <= where.windowStart.lte.getTime()) {
            rows.delete(key)
            count += 1
          }
        }
        return { count }
      },
    },
  }
}

const forwarded = address => headers({ 'x-forwarded-for': address })
const expectedKey = address => `AUTH_RATE_LIMIT:SIGNUP:ADDRESS:${createHash('sha256').update(address, 'utf8').digest('hex')}`

describe('FR-120 signup rate limit', () => {
  it('permits exactly the configured number of attempts, then refuses', async () => {
    const db = createRateLimitDB()
    const limiter = createSignupRateLimiter({ max: 3, windowMs: 1000, db, now: () => new Date(0), env: trustOneProxy })

    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect(await limiter.check(forwarded('1.2.3.4'))).toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 1,
    })
  })

  it('keeps different addresses in separate buckets', async () => {
    const limiter = createSignupRateLimiter({ max: 1, windowSeconds: 1, db: createRateLimitDB(), now: () => new Date(0), env: trustOneProxy })

    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(false)
    expect((await limiter.check(forwarded('5.6.7.8'))).allowed).toBe(true)
  })

  it('shares the address count across limiter instances backed by the same database', async () => {
    const db = createRateLimitDB()
    const firstInstance = createSignupRateLimiter({ max: 1, windowSeconds: 60, db, now: () => new Date(0), env: trustOneProxy })
    const secondInstance = createSignupRateLimiter({ max: 1, windowSeconds: 60, db, now: () => new Date(0), env: trustOneProxy })

    expect((await firstInstance.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect((await secondInstance.check(forwarded('1.2.3.4'))).allowed).toBe(false)
  })

  it('reopens the window once it has elapsed', async () => {
    let clock = 0
    const limiter = createSignupRateLimiter({ max: 1, windowMs: 1000, db: createRateLimitDB(), now: () => new Date(clock), env: trustOneProxy })

    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(false)

    clock = 1000
    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
  })

  it('removes expired signup rows without touching other rate-limit buckets', async () => {
    let clock = 0
    const db = createRateLimitDB()
    const limiter = createSignupRateLimiter({ max: 2, windowMs: 1000, db, now: () => new Date(clock), env: trustOneProxy })
    const loginKey = 'AUTH_RATE_LIMIT:LOGIN:ADDRESS:preserved'
    db.rows.set(loginKey, { key: loginKey, windowStart: new Date(0), count: 1 })

    await limiter.check(forwarded('1.2.3.4'))
    clock = 61_000
    await limiter.check(forwarded('5.6.7.8'))

    expect([...db.rows.keys()]).toEqual([loginKey, expectedKey('5.6.7.8')])
  })

  it('counts refused attempts without moving the fixed window or its Retry-After', async () => {
    let clock = 0
    const db = createRateLimitDB()
    const limiter = createSignupRateLimiter({ max: 1, windowMs: 1000, db, now: () => new Date(clock), env: trustOneProxy })

    await limiter.check(forwarded('1.2.3.4'))
    clock = 100
    expect(await limiter.check(forwarded('1.2.3.4'))).toMatchObject({ allowed: false, retryAfterSeconds: 1 })
    expect(db.rows.get(expectedKey('1.2.3.4')).count).toBe(2)
    clock = 800
    expect(await limiter.check(forwarded('1.2.3.4'))).toMatchObject({ allowed: false, retryAfterSeconds: 1 })
    expect(db.rows.get(expectedKey('1.2.3.4')).count).toBe(3)
    clock = 1000
    expect((await limiter.check(forwarded('1.2.3.4'))).allowed).toBe(true)
    expect(db.rows.get(expectedKey('1.2.3.4')).count).toBe(1)
  })

  it('uses one installation-wide unknown bucket when no valid trusted address is available', async () => {
    const env = { ZURI_TRUSTED_PROXY_HOPS: '2' }
    const db = createRateLimitDB()
    const limiter = createSignupRateLimiter({ max: 1, windowSeconds: 60, db, now: () => new Date(0), env })

    expect(signupSourceKey(headers(), env)).toBe(expectedKey('unknown'))
    expect(signupSourceKey(forwarded('198.51.100.8'), env)).toBe(expectedKey('unknown'))
    expect(signupSourceKey(forwarded('not-an-ip, 10.0.0.2'), env)).toBe(expectedKey('unknown'))
    expect((await limiter.check(headers())).allowed).toBe(true)
    expect((await limiter.check(forwarded('198.51.100.8'))).allowed).toBe(false)
    expect((await limiter.check(forwarded('not-an-ip, 10.0.0.2'))).allowed).toBe(false)
  })

  it('uses the configured rightmost trusted hop, not the caller supplied leftmost address', async () => {
    const env = { ZURI_TRUSTED_PROXY_HOPS: '2' }
    const db = createRateLimitDB()
    const limiter = createSignupRateLimiter({ max: 1, windowSeconds: 60, db, now: () => new Date(0), env })

    expect(signupSourceKey(forwarded('198.51.100.99, 10.0.0.1, 10.0.0.2'), env)).toBe(expectedKey('10.0.0.1'))
    expect((await limiter.check(forwarded('198.51.100.99, 10.0.0.1, 10.0.0.2'))).allowed).toBe(true)
    expect((await limiter.check(forwarded('203.0.113.40, 10.0.0.1, 10.0.0.2'))).allowed).toBe(false)
  })

  it('fails closed when trusted proxy hop configuration is invalid', async () => {
    const limiter = createSignupRateLimiter({
      db: createRateLimitDB(),
      env: { ZURI_TRUSTED_PROXY_HOPS: '1.5' },
      now: () => new Date(0),
    })

    await expect(limiter.check(forwarded('203.0.113.7'))).rejects.toThrow('RATE_LIMIT_CONFIGURATION_INVALID')
  })

  it('rethrows database errors so the caller can fail closed', async () => {
    const failure = new Error('database offline')
    const db = {
      rateLimitBucket: {
        deleteMany: async () => ({ count: 0 }),
        findUnique: async () => { throw failure },
      },
    }
    const limiter = createSignupRateLimiter({ db, now: () => new Date(0), env: trustOneProxy })

    await expect(limiter.check(forwarded('203.0.113.7'))).rejects.toBe(failure)
  })

  it('keeps the public signup budget generous for one NAT and bounded to fifteen minutes', () => {
    expect(SIGNUP_RATE_LIMIT_MAX).toBe(20)
    expect(SIGNUP_RATE_LIMIT_WINDOW_MS).toBe(15 * 60 * 1000)
  })
})
