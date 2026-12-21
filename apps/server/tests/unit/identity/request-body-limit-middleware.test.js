import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// @req FR-252 — the middleware refuses an oversized or unmeasurable API write with the
//   shared JSON envelope, after the Origin check and before the rate limiter.
// @req FR-224 — a refused write spends no per-viewer API budget.
// @spec ADR-097, ADR-058
// @tested tests/unit/identity/request-body-limit-middleware.test.js

const limiter = vi.hoisted(() => ({ check: vi.fn() }))
vi.mock('@/modules/identity/api-rate-limit', async importOriginal => ({
  ...(await importOriginal()),
  getApiRateLimiter: () => limiter,
}))

import { middleware } from '@/middleware.js'

const MIB = 1024 * 1024
const origin = 'https://zuri.example'

function write(pathname, headers = {}, { method = 'POST', body } = {}) {
  return new NextRequest(`${origin}${pathname}`, {
    method,
    headers: { host: 'zuri.example', origin, ...headers },
    ...(body === undefined ? {} : { body }),
  })
}

async function envelope(response) {
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/i)
  const body = await response.json()
  expect(body.requestId).toBe(response.headers.get('x-request-id'))
  expect(body.retryable).toBe(false)
  return body
}

const passedThrough = response => response.headers.get('x-middleware-next') === '1'

describe('middleware request body limit', () => {
  beforeEach(() => {
    limiter.check.mockReset()
    limiter.check.mockResolvedValue({ allowed: true })
  })

  it('answers 413 with the shared envelope and never reaches the rate limiter', async () => {
    const response = await middleware(write('/api/projects', { 'content-length': String(MIB + 1) }))

    expect(response.status).toBe(413)
    expect(passedThrough(response)).toBe(false)
    const body = await envelope(response)
    expect(body).toMatchObject({ code: 'REQUEST_BODY_TOO_LARGE', maxBytes: MIB })
    expect(body.message).toMatch(/[฀-๿]/)
    expect(limiter.check).not.toHaveBeenCalled()
  })

  it('lets an in-limit write reach the next handler and spends one unit of API budget', async () => {
    const response = await middleware(write('/api/projects', { 'content-length': String(MIB) }, { body: 'x'.repeat(MIB) }))

    expect(passedThrough(response)).toBe(true)
    expect(limiter.check).toHaveBeenCalledTimes(1)
    expect(limiter.check.mock.calls[0][0]).toMatchObject({ method: 'POST', pathname: '/api/projects' })
  })

  it('lets bodiless writes through, with and without Content-Length: 0', async () => {
    expect(passedThrough(await middleware(write('/api/projects')))).toBe(true)
    expect(passedThrough(await middleware(write('/api/projects', { 'content-length': '0' })))).toBe(true)
    expect(passedThrough(await middleware(write('/api/knowledge/sources/s-1', {}, { method: 'DELETE' })))).toBe(true)
    expect(limiter.check).toHaveBeenCalledTimes(3)
  })

  it('answers the origin check first: a foreign-origin oversized write is CSRF_INVALID, not 413', async () => {
    const response = await middleware(new NextRequest(`${origin}/api/projects`, {
      method: 'POST',
      headers: {
        host: 'zuri.example',
        origin: 'https://attacker.invalid',
        'sec-fetch-site': 'cross-site',
        'content-length': String(64 * MIB),
      },
    }))

    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('CSRF_INVALID')
    expect(limiter.check).not.toHaveBeenCalled()
  })

  it('refuses a malformed Content-Length with 400 and spends no budget', async () => {
    const response = await middleware(write('/api/projects', { 'content-length': '12abc' }))
    expect(response.status).toBe(400)
    expect(await envelope(response)).toMatchObject({ code: 'REQUEST_BODY_LENGTH_INVALID' })
    expect(limiter.check).not.toHaveBeenCalled()
  })

  it('answers 411 to a chunked body on a route that must declare its length', async () => {
    const response = await middleware(write('/api/projects', { 'transfer-encoding': 'chunked' }))
    expect(response.status).toBe(411)
    expect(await envelope(response)).toMatchObject({ code: 'REQUEST_BODY_LENGTH_REQUIRED' })
    expect(limiter.check).not.toHaveBeenCalled()
  })

  it('does not apply to reads, whatever the headers say', async () => {
    const response = await middleware(write('/api/projects', { 'content-length': String(1024 * MIB) }, { method: 'GET' }))
    expect(passedThrough(response)).toBe(true)
    expect(limiter.check).toHaveBeenCalledTimes(1)
  })

  describe('routes that must keep working', () => {
    it('passes ordinary sign-in and sign-up submissions', async () => {
      const form = 'email=owner%40example.com&password=correct-horse-battery-staple'
      for (const pathname of ['/api/auth/login', '/api/auth/signup', '/api/auth/logout']) {
        const response = await middleware(write(pathname, {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': String(Buffer.byteLength(form)),
        }, { body: form }))
        expect(passedThrough(response), pathname).toBe(true)
      }
    })

    it('passes a signed LINE webhook delivery, with or without a declared length', async () => {
      const raw = JSON.stringify({ destination: 'U1', events: [{ type: 'message', message: { type: 'text', text: 'สวัสดี' } }] })
      const headers = { 'content-type': 'application/json', 'x-line-signature': 'c2lnbmF0dXJl' }
      const declared = await middleware(write('/api/line-oa/accounts/acc-1/webhook', {
        ...headers, 'content-length': String(Buffer.byteLength(raw)),
      }, { body: raw }))
      expect(passedThrough(declared)).toBe(true)

      const chunked = await middleware(write('/api/line-oa/accounts/acc-1/webhook', { ...headers, 'transfer-encoding': 'chunked' }))
      expect(passedThrough(chunked)).toBe(true)

      const oversized = await middleware(write('/api/line-oa/accounts/acc-1/webhook', { ...headers, 'content-length': String(MIB + 1) }))
      expect(oversized.status).toBe(413)
    })

    it('gives upload routes their own, larger ceiling and keeps everything else at 1 MiB', async () => {
      const evidence = await middleware(write('/api/assets/evidence', {
        'content-type': 'multipart/form-data; boundary=x',
        'content-length': String(20 * MIB + 512 * 1024),
      }))
      expect(passedThrough(evidence)).toBe(true)

      const tooBig = await middleware(write('/api/assets/evidence', { 'content-length': String(22 * MIB) }))
      expect(tooBig.status).toBe(413)
      expect((await tooBig.json()).maxBytes).toBe(21 * MIB)

      const sibling = await middleware(write('/api/assets/evidence/e-1/review', { 'content-length': String(2 * MIB) }))
      expect(sibling.status).toBe(413)
    })
  })

  it('honours ZURI_API_MAX_BODY_BYTES for unlisted routes only', async () => {
    const previous = process.env.ZURI_API_MAX_BODY_BYTES
    process.env.ZURI_API_MAX_BODY_BYTES = String(128 * 1024)
    try {
      const refused = await middleware(write('/api/projects', { 'content-length': String(128 * 1024 + 1) }))
      expect(refused.status).toBe(413)
      expect((await refused.json()).maxBytes).toBe(128 * 1024)

      const webhook = await middleware(write('/api/line-oa/accounts/acc-1/webhook', { 'content-length': String(MIB) }))
      expect(passedThrough(webhook)).toBe(true)
    } finally {
      if (previous === undefined) delete process.env.ZURI_API_MAX_BODY_BYTES
      else process.env.ZURI_API_MAX_BODY_BYTES = previous
    }
  })
})
