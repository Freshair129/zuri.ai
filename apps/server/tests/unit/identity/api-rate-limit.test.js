import { describe, expect, it, vi } from 'vitest'
import {
  API_RATE_LIMIT_DEFAULTS,
  apiRateLimitEnabled,
  apiRateLimitViewerKey,
  classifyApiRoute,
  createApiRateLimiter,
  resolveApiRateLimits,
} from '@/modules/identity/api-rate-limit'

// @req FR-224 — general per-viewer API budget on RateLimitBucket; fails open.
// @spec ADR-058, SEC-006
// @tested tests/unit/identity/api-rate-limit.test.js

function createRateLimitDB({ failWith } = {}) {
  const rows = new Map()
  const guard = () => { if (failWith) throw failWith }
  return {
    rows,
    rateLimitBucket: {
      async findUnique({ where: { key } }) {
        guard()
        const row = rows.get(key)
        return row ? { ...row, windowStart: new Date(row.windowStart) } : null
      },
      async create({ data }) {
        guard()
        if (rows.has(data.key)) {
          throw Object.assign(new Error('unique'), { name: 'PrismaClientKnownRequestError', code: 'P2002' })
        }
        rows.set(data.key, { ...data, windowStart: new Date(data.windowStart) })
        return {}
      },
      async updateMany({ where, data }) {
        guard()
        const row = rows.get(where.key)
        if (!row || row.count !== where.count || row.windowStart.getTime() !== where.windowStart.getTime()) return { count: 0 }
        Object.assign(row, data)
        return { count: 1 }
      },
      async deleteMany({ where }) {
        guard()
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

const headers = (entries = {}) => new Headers(entries)
const session = value => headers({ cookie: `other=1; zuri_session=${value}`, 'x-forwarded-for': '203.0.113.9' })
const env = { ZURI_TRUSTED_PROXY_HOPS: '1' }

describe('classifyApiRoute', () => {
  it('exempts health, auth, internal and token/signature-gated machine routes', () => {
    for (const path of [
      '/api/health',
      '/api/auth/login',
      '/api/auth/csrf',
      '/api/internal/scm/v1/anything',
      '/api/line-oa/worker',
      '/api/line-oa/rich-menu-worker',
      '/api/line-oa/accounts/abc/webhook',
      '/api/integrations/notion/webhook',
      '/api/agent/memory-retention',
      '/api/agent/trace-retention-sweep',
      '/api/crm/archive-expiry',
      '/api/crm/retention-sweep',
      '/api/integration/raw-retention-sweep',
      '/api/platform/programme-usage-reports',
      '/api/platform/task-usage-ledger',
      '/api/platform/usage-events/rollup',
      '/api/growth/external-marketing-reports',
    ]) expect(classifyApiRoute('POST', path), path).toBe('exempt')
  })

  it('does not exempt look-alike session routes', () => {
    expect(classifyApiRoute('GET', '/api/line-oa/accounts/abc')).toBe('read')
    expect(classifyApiRoute('POST', '/api/healthcheck-extra')).toBe('write')
    expect(classifyApiRoute('GET', '/api/line-oa/workers')).toBe('read')
  })

  it('classifies by method and expensive prefix', () => {
    expect(classifyApiRoute('GET', '/api/projects')).toBe('read')
    expect(classifyApiRoute('post', '/api/projects')).toBe('write')
    expect(classifyApiRoute('GET', '/api/backup/export')).toBe('expensive')
    expect(classifyApiRoute('POST', '/api/backup/import')).toBe('expensive')
    // FR-298 — the Tenant data export is a bulk read, expensive for every method.
    expect(classifyApiRoute('GET', '/api/tenant/export')).toBe('expensive')
    expect(classifyApiRoute('GET', '/api/knowledge/queries')).toBe('read')
    expect(classifyApiRoute('POST', '/api/knowledge/queries')).toBe('expensive')
    expect(classifyApiRoute('POST', '/api/agent/approval-requests')).toBe('expensive')
    expect(classifyApiRoute('POST', '/api/agent/approval-notifications/1')).toBe('write')
    expect(classifyApiRoute('POST', '/api/mcp')).toBe('expensive')
    expect(classifyApiRoute('POST', '/api/ingest/documents')).toBe('expensive')
  })

  it('treats non-API paths as exempt', () => {
    expect(classifyApiRoute('GET', '/overview')).toBe('exempt')
  })
})

describe('configuration', () => {
  it('is on by default and switched off by the kill switch', () => {
    expect(apiRateLimitEnabled({})).toBe(true)
    for (const value of ['off', 'OFF', '0', 'false', 'disabled']) {
      expect(apiRateLimitEnabled({ ZURI_API_RATE_LIMIT: value })).toBe(false)
    }
    expect(apiRateLimitEnabled({ ZURI_API_RATE_LIMIT: 'on' })).toBe(true)
  })

  it('uses generous defaults and ignores invalid overrides', () => {
    expect(resolveApiRateLimits({})).toEqual({ read: 600, write: 240, expensive: 60, addressMultiplier: 5 })
    expect(resolveApiRateLimits({
      ZURI_API_RATE_LIMIT_READ_PER_MIN: '10',
      ZURI_API_RATE_LIMIT_WRITE_PER_MIN: 'abc',
      ZURI_API_RATE_LIMIT_EXPENSIVE_PER_MIN: '-4',
    })).toMatchObject({ read: 10, write: API_RATE_LIMIT_DEFAULTS.write, expensive: API_RATE_LIMIT_DEFAULTS.expensive })
  })
})

describe('apiRateLimitViewerKey', () => {
  // FR-318: the public surface ignores cookies, so a made-up one must not open a new budget.
  it('keys the public surface on the bearer credential only', () => {
    const plain = apiRateLimitViewerKey(headers({ authorization: 'Bearer apik_x' }), '/api/v1/businesses')
    const forged = apiRateLimitViewerKey(headers({ authorization: 'Bearer apik_x', cookie: 'zuri_session=random' }), '/api/v1/businesses')
    expect(forged).toBe(plain)
    expect(plain.startsWith('B:')).toBe(true)
    expect(apiRateLimitViewerKey(headers({ cookie: 'zuri_session=random' }), '/api/v1/businesses')).toBeNull()
  })

  it('hashes the session cookie, then bearer, never the raw credential', () => {
    const cookieKey = apiRateLimitViewerKey(headers({ cookie: 'a=1; zuri_session=secret-token' }))
    expect(cookieKey).toMatch(/^S:[0-9a-f]{64}$/)
    expect(cookieKey).not.toContain('secret-token')
    expect(apiRateLimitViewerKey(headers({ authorization: 'Bearer abc' }))).toMatch(/^B:[0-9a-f]{64}$/)
    expect(apiRateLimitViewerKey(headers({ cookie: 'a=1' }))).toBeNull()
  })
})

describe('createApiRateLimiter', () => {
  const small = { ...env, ZURI_API_RATE_LIMIT_READ_PER_MIN: '3', ZURI_API_RATE_LIMIT_ADDRESS_MULTIPLIER: '100' }

  it('allows up to the limit then refuses with a retry delay, per viewer', async () => {
    const db = createRateLimitDB()
    const clock = { t: 1_000_000 }
    const limiter = createApiRateLimiter({ db, now: () => clock.t, env: small })
    const call = value => limiter.check({ method: 'GET', pathname: '/api/projects', headers: session(value) })

    for (let i = 0; i < 3; i += 1) expect((await call('a')).allowed).toBe(true)
    const refused = await call('a')
    expect(refused.allowed).toBe(false)
    expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1)
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60)
    expect((await call('b')).allowed).toBe(true) // another viewer is unaffected

    clock.t += 61_000
    expect((await call('a')).allowed).toBe(true) // new window
  })

  it('keeps route classes in separate buckets', async () => {
    const db = createRateLimitDB()
    const limiter = createApiRateLimiter({ db, env: { ...small, ZURI_API_RATE_LIMIT_WRITE_PER_MIN: '1' } })
    expect((await limiter.check({ method: 'POST', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
    expect((await limiter.check({ method: 'POST', pathname: '/api/projects', headers: session('a') })).allowed).toBe(false)
    expect((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
  })

  it('falls back to the address when there is no credential, and skips when there is neither', async () => {
    const db = createRateLimitDB()
    const limiter = createApiRateLimiter({ db, env: small })
    const anon = headers({ 'x-forwarded-for': '198.51.100.7' })
    for (let i = 0; i < 3; i += 1) expect((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: anon })).allowed).toBe(true)
    expect((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: anon })).allowed).toBe(false)

    const before = db.rows.size
    for (let i = 0; i < 10; i += 1) {
      expect((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: headers() })).allowed).toBe(true)
    }
    expect(db.rows.size).toBe(before)
  })

  it('caps one address that rotates credentials', async () => {
    const db = createRateLimitDB()
    const limiter = createApiRateLimiter({ db, env: { ...env, ZURI_API_RATE_LIMIT_READ_PER_MIN: '2', ZURI_API_RATE_LIMIT_ADDRESS_MULTIPLIER: '2' } })
    const results = []
    for (let i = 0; i < 6; i += 1) {
      results.push((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: session(`fresh-${i}`) })).allowed)
    }
    expect(results).toEqual([true, true, true, true, false, false])
  })

  it('never counts exempt routes and honours the kill switch', async () => {
    const db = createRateLimitDB()
    const limiter = createApiRateLimiter({ db, env: { ...small, ZURI_API_RATE_LIMIT_READ_PER_MIN: '1' } })
    for (let i = 0; i < 5; i += 1) {
      expect((await limiter.check({ method: 'GET', pathname: '/api/health', headers: session('a') })).allowed).toBe(true)
    }
    expect(db.rows.size).toBe(0)

    const off = createApiRateLimiter({ db, env: { ...small, ZURI_API_RATE_LIMIT: 'off', ZURI_API_RATE_LIMIT_READ_PER_MIN: '1' } })
    for (let i = 0; i < 5; i += 1) {
      expect((await off.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
    }
    expect(db.rows.size).toBe(0)
  })

  it('fails open on database errors and invalid proxy configuration', async () => {
    const warn = vi.fn()
    const broken = createApiRateLimiter({ db: createRateLimitDB({ failWith: new Error('db down') }), env: small, warn })
    for (let i = 0; i < 10; i += 1) {
      expect((await broken.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
    }
    expect(warn).toHaveBeenCalledTimes(1)

    const badHops = createApiRateLimiter({ db: createRateLimitDB(), env: { ZURI_TRUSTED_PROXY_HOPS: 'x' }, warn })
    expect((await badHops.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
  })

  it('does not refuse on compare-and-set contention while the bucket has room', async () => {
    const db = createRateLimitDB()
    db.rateLimitBucket.updateMany = async () => ({ count: 0 }) // every CAS lost
    const limiter = createApiRateLimiter({ db, env: { ...env, ZURI_API_RATE_LIMIT_READ_PER_MIN: '100' } })
    await limiter.check({ method: 'GET', pathname: '/api/projects', headers: session('a') }) // creates the row
    expect((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
  })

  it('removes expired buckets without touching other prefixes', async () => {
    const db = createRateLimitDB()
    const old = new Date(1_000_000 - 20 * 60 * 1000)
    db.rows.set('API_RATE_LIMIT:READ:S:old', { key: 'API_RATE_LIMIT:READ:S:old', windowStart: old, count: 1 })
    db.rows.set('AUTH_RATE_LIMIT:LOGIN:x', { key: 'AUTH_RATE_LIMIT:LOGIN:x', windowStart: old, count: 1 })
    const limiter = createApiRateLimiter({ db, now: () => 1_000_000, env: small })
    await limiter.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(db.rows.has('API_RATE_LIMIT:READ:S:old')).toBe(false)
    expect(db.rows.has('AUTH_RATE_LIMIT:LOGIN:x')).toBe(true)
  })
})

describe('unconfigured database', () => {
  it('importing the module and checking never throws when the db client cannot load', async () => {
    vi.resetModules()
    vi.doMock('@/lib/db', () => { throw new Error('PRODUCTION_DATABASE_URL_REQUIRED') })
    const warn = vi.fn()
    const fresh = await import('@/modules/identity/api-rate-limit')
    const limiter = fresh.createApiRateLimiter({ env, warn })
    expect((await limiter.check({ method: 'GET', pathname: '/api/projects', headers: session('a') })).allowed).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
    vi.doUnmock('@/lib/db')
  })
})
