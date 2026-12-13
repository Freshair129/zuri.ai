// @req FR-142 — deep health: bearer-gated, coarse states only, 503 when db or tables fail.
// @spec SEC-009, SEC-001
// @tested tests/unit/health-deep-route.test.js
import { describe, expect, it, vi } from 'vitest'
import { classifyApiRoute } from '@/modules/identity/api-rate-limit'

vi.mock('@/lib/db', () => ({ default: {} }))
const { createDeepHealthGet } = await import('@/app/api/health/deep/route')

const token = 'h'.repeat(40)
const req = (auth) => new Request('http://local/api/health/deep', { headers: auth ? { authorization: auth } : {} })
const makeDb = ({ query, bucket, audit } = {}) => ({
  $queryRaw: vi.fn(query || (async () => [1])),
  rateLimitBucket: { findFirst: vi.fn(bucket || (async () => null)) },
  auditEvent: { findFirst: vi.fn(audit || (async () => ({ occurredAt: new Date(1_000_000) }))) },
})
const make = (db, env = { ZURI_HEALTH_DEEP_TOKEN: token }) => createDeepHealthGet({ db, env, clock: () => 1_000_000 })

describe('GET /api/health/deep', () => {
  it('fails closed without a configured or matching bearer, before any query', async () => {
    const db = makeDb()
    expect((await make(db)(req())).status).toBe(401)
    expect((await make(db)(req('Bearer nope'))).status).toBe(401)
    expect((await make(db, {})(req(`Bearer ${token}`))).status).toBe(401)
    expect(db.$queryRaw).not.toHaveBeenCalled()
  })

  it('reports ok with coarse states', async () => {
    const res = await make(makeDb())(req(`Bearer ${token}`))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ status: 'ok', checks: { database: 'ok', rateLimitTable: 'ok', retentionSweep: 'recent' }, config: { ok: true } })
  })

  it('answers 200 warn when only configuration or retention is off', async () => {
    const env = { ZURI_HEALTH_DEEP_TOKEN: token, ZURI_TRUSTED_PROXY_HOPS: 'x' }
    const res = await make(makeDb({ audit: async () => null }), env)(req(`Bearer ${token}`))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.status).toBe('warn')
    expect(body.checks.retentionSweep).toBe('none')
    expect(body.config.problems).toEqual([{ code: 'NUMERIC_ENV_INVALID', variable: 'ZURI_TRUSTED_PROXY_HOPS' }])
  })

  it('answers 503 and leaks no error text when the database or table fails', async () => {
    const secret = 'postgresql://user:hunter2@db.internal/zuri'
    const res = await make(makeDb({ query: async () => { throw new Error(secret) } }))(req(`Bearer ${token}`))
    expect(res.status).toBe(503)
    const text = await res.text()
    expect(JSON.parse(text)).toMatchObject({ status: 'degraded', checks: { database: 'unreachable', rateLimitTable: 'skipped' } })
    expect(text).not.toContain('hunter2')
    const res2 = await make(makeDb({ bucket: async () => { throw new Error('no such table') } }))(req(`Bearer ${token}`))
    expect(res2.status).toBe(503)
    expect(await res2.text()).not.toContain('no such table')
  })

  it('is exempt from the API rate limiter', () => {
    expect(classifyApiRoute('GET', '/api/health/deep')).toBe('exempt')
  })
})
