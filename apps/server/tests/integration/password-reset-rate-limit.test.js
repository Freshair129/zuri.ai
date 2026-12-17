import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import {
  AUTHENTICATION_RATE_LIMITS,
  passwordResetRateLimitKey,
} from '@/modules/identity/rate-limit'
import {
  authenticateUser,
  hashPassword,
  hashPasswordResetToken,
} from '@/modules/identity/auth-service'
import { POST as resetPasswordRoute } from '@/app/api/auth/reset-password/route'

// @req FR-104 — the public reset consumer is metered per client address, keyed
//   by headers only (never the token), and still completes a real reset.
// @spec SDD-054, SEC-008, SEC-014
// @tested tests/integration/password-reset-rate-limit.test.js

const LIMIT = AUTHENTICATION_RATE_LIMITS.passwordReset.address.limit
const secretEnv = { ZURI_SESSION_SECRET: 'integration-reset-rate-secret-0123456789abcdef' }
const buckets = new Set()
let staff

function request(token, address, newPassword = 'a-brand-new-password') {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (address) headers.set('x-forwarded-for', `203.0.113.254, ${address}`)
  buckets.add(passwordResetRateLimitKey(headers))
  return new Request('http://localhost/api/auth/reset-password', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token, newPassword }),
  })
}

async function mintToken() {
  const raw = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '')
  await prisma.passwordResetToken.create({
    data: {
      id: randomUUID(),
      personId: staff.id,
      token: hashPasswordResetToken(raw),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  })
  return raw
}

describe('password reset consumer rate limit (FR-104)', () => {
  beforeAll(async () => {
    staff = await prisma.person.create({
      data: {
        id: randomUUID(),
        code: `PER-RLRESET-${randomUUID().slice(0, 8)}`,
        displayName: 'Rate Reset Staff',
        credential: { create: { passwordHash: hashPassword('the-old-password') } },
      },
    })
  })

  afterAll(async () => {
    await prisma.rateLimitBucket.deleteMany({ where: { key: { in: [...buckets] } } })
  })

  it('still completes a real reset end to end through the route', async () => {
    const token = await mintToken()
    const res = await resetPasswordRoute(request(token, '198.51.100.10'))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ success: true })

    const login = await authenticateUser({ username: staff.code, password: 'a-brand-new-password', env: secretEnv })
    expect(login.success).toBe(true)

    // Single use survives the new ordering.
    const replay = await resetPasswordRoute(request(token, '198.51.100.10', 'another-new-password'))
    expect(replay.status).toBe(400)
    await expect(replay.json()).resolves.toEqual({ error: 'INVALID_OR_EXPIRED_TOKEN' })
  })

  it('answers 429 after the per-address limit, with Retry-After, and is per address', async () => {
    const address = '198.51.100.20'
    for (let i = 0; i < LIMIT; i += 1) {
      const res = await resetPasswordRoute(request(`garbage-${i}`, address))
      expect(res.status).toBe(400)
      await expect(res.json()).resolves.toEqual({ error: 'INVALID_OR_EXPIRED_TOKEN' })
    }

    const limited = await resetPasswordRoute(request('garbage-over', address))
    expect(limited.status).toBe(429)
    const body = await limited.json()
    expect(body).toEqual({ success: false, error: 'PASSWORD_RESET_RATE_LIMITED', retryAfterSeconds: expect.any(Number) })
    expect(body.retryAfterSeconds).toBeGreaterThan(0)
    expect(limited.headers.get('retry-after')).toBe(String(body.retryAfterSeconds))

    // Even a perfectly valid token is refused from the exhausted address ...
    const valid = await mintToken()
    const blocked = await resetPasswordRoute(request(valid, address, 'blocked-new-password'))
    expect(blocked.status).toBe(429)

    // ... while a different address is unaffected and the same token still works there.
    const elsewhere = await resetPasswordRoute(request(valid, '198.51.100.21', 'elsewhere-new-password'))
    expect(elsewhere.status).toBe(200)
  })

  it('keys on the address only, never the token: varying tokens share one bucket', async () => {
    const address = '198.51.100.30'
    const key = passwordResetRateLimitKey(new Headers({ 'x-forwarded-for': `203.0.113.254, ${address}` }))
    buckets.add(key)
    for (let i = 0; i < 3; i += 1) await resetPasswordRoute(request(`different-token-${randomUUID()}`, address))
    const row = await prisma.rateLimitBucket.findUnique({ where: { key } })
    expect(row.count).toBe(3)
    expect(key).not.toContain(address)
  })

  it('meters callers with no usable address in one shared bucket instead of skipping the limit', async () => {
    const res = await resetPasswordRoute(request('no-address-token', undefined))
    expect(res.status).toBe(400)
    const key = passwordResetRateLimitKey(new Headers())
    const row = await prisma.rateLimitBucket.findUnique({ where: { key } })
    expect(row?.count).toBeGreaterThanOrEqual(1)
  })
})
