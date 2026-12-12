import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// @req FR-224 — middleware answers 429 with Retry-After and a Thai message when the
//   general API budget is exhausted, and lets the request through otherwise.
// @spec ADR-058
// @tested tests/unit/identity/api-rate-limit-middleware.test.js

const limiter = vi.hoisted(() => ({ check: vi.fn() }))
vi.mock('@/modules/identity/api-rate-limit', async importOriginal => ({
  ...(await importOriginal()),
  getApiRateLimiter: () => limiter,
}))

import { middleware } from '@/middleware.js'

describe('middleware API rate limit', () => {
  beforeEach(() => limiter.check.mockReset())

  it('returns a typed 429 with Retry-After and a Thai message', async () => {
    limiter.check.mockResolvedValue({ allowed: false, retryAfterSeconds: 17, routeClass: 'read' })
    const response = await middleware(new NextRequest('https://zuri.example/api/projects', {
      headers: { cookie: 'zuri_session=abc', host: 'zuri.example' },
    }))

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('17')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/i)
    const body = await response.json()
    expect(body).toMatchObject({ code: 'API_RATE_LIMITED', retryable: true, retryAfterSeconds: 17 })
    expect(body.message).toMatch(/[฀-๿]/)
  })

  it('passes allowed requests through', async () => {
    limiter.check.mockResolvedValue({ allowed: true })
    const response = await middleware(new NextRequest('https://zuri.example/api/projects', { headers: { host: 'zuri.example' } }))
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it('checks the Origin guard first and does not spend budget on refused writes', async () => {
    const response = await middleware(new NextRequest('https://zuri.example/api/projects', {
      method: 'POST',
      headers: { origin: 'https://attacker.invalid', 'sec-fetch-site': 'cross-site', host: 'zuri.example' },
    }))
    expect(response.status).toBe(403)
    expect(limiter.check).not.toHaveBeenCalled()
  })
})
