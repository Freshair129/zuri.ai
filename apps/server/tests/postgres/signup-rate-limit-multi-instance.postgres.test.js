// @req FR-120 — the shared per-address signup budget is a compensating control
//   for the enumeration a distinguishable "email taken" answer permits.
// @spec SEC-008, ADR-124
// @tested tests/postgres/signup-rate-limit-multi-instance.postgres.test.js

import { afterAll, afterEach, beforeAll, describe, expect, it, inject } from 'vitest'
import { PrismaClient } from '@zuri/prisma-postgres'
import { createSignupRateLimiter, signupSourceKey } from '@/modules/identity/signup-rate-limit'

const env = { ZURI_TRUSTED_PROXY_HOPS: '1' }
const databaseUrl = inject('testDatabaseUrl')
if (!databaseUrl || !/^postgres(?:ql)?:/i.test(databaseUrl)) {
  throw new Error('SIGNUP_RATE_LIMIT_POSTGRES_TEST_DATABASE_NOT_PROVIDED')
}

const SIGNUP_BUCKET_PREFIX = 'AUTH_RATE_LIMIT:SIGNUP:ADDRESS:'
const keysToClean = new Set()
let clientA
let clientB

function requestHeaders(trustedAddress, spoofedAddress = 'spoofed') {
  return new Headers({ 'x-forwarded-for': `${spoofedAddress}, ${trustedAddress}` })
}

function trackAddress(trustedAddress, spoofedAddress) {
  keysToClean.add(signupSourceKey(requestHeaders(trustedAddress, spoofedAddress), env))
}

beforeAll(async () => {
  clientA = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  clientB = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  await Promise.all([clientA.$connect(), clientB.$connect()])
  expect(clientA).not.toBe(clientB)
})

async function cleanupTrackedBuckets() {
  const keys = [...keysToClean]
  if (!keys.length) return

  await clientA.rateLimitBucket.deleteMany({
    where: {
      key: { in: keys, startsWith: SIGNUP_BUCKET_PREFIX },
    },
  })
  keysToClean.clear()
}

afterEach(async () => {
  await cleanupTrackedBuckets()
})

afterAll(async () => {
  try {
    await cleanupTrackedBuckets()
  } finally {
    await Promise.allSettled([clientA?.$disconnect(), clientB?.$disconnect()])
  }
})

function controllableClock(initial = Date.now()) {
  let value = initial
  return {
    now: () => value,
    set: next => { value = next },
  }
}

describe('FR-120 PostgreSQL signup rate limit across instances', () => {
  it('shares the address budget between independent Prisma instances', async () => {
    const address = '203.0.113.9'
    const headers = requestHeaders(address)
    trackAddress(address)
    const limiterA = createSignupRateLimiter({ max: 3, windowSeconds: 60, db: clientA, env })
    const limiterB = createSignupRateLimiter({ max: 3, windowSeconds: 60, db: clientB, env })

    await expect(limiterA.check(headers)).resolves.toMatchObject({ allowed: true })
    await expect(limiterA.check(headers)).resolves.toMatchObject({ allowed: true })
    await expect(limiterB.check(headers)).resolves.toMatchObject({ allowed: true })

    const fourth = await limiterA.check(headers)
    expect(fourth).toMatchObject({ allowed: false })
    expect(fourth.retryAfterSeconds).toBeGreaterThanOrEqual(1)

    const fifth = await limiterB.check(headers)
    expect(fifth).toMatchObject({ allowed: false })
    expect(fifth.retryAfterSeconds).toBeGreaterThanOrEqual(1)
  })

  it('allows exactly five of twelve concurrent attempts split across instances', async () => {
    const address = '203.0.113.10'
    const headers = requestHeaders(address)
    trackAddress(address)
    const limiterA = createSignupRateLimiter({ max: 5, windowSeconds: 60, db: clientA, env })
    const limiterB = createSignupRateLimiter({ max: 5, windowSeconds: 60, db: clientB, env })

    const results = await Promise.all(Array.from({ length: 12 }, (_, index) =>
      (index % 2 === 0 ? limiterA : limiterB).check(headers)))

    expect(results.filter(result => result.allowed)).toHaveLength(5)
    expect(results.filter(result => !result.allowed)).toHaveLength(7)
    expect(results.filter(result => !result.allowed).every(result => result.retryAfterSeconds >= 1)).toBe(true)
  })

  it('uses the rightmost trusted address, shares spoofed-prefix variants, and separates trusted addresses', async () => {
    const trustedAddress = '203.0.113.11'
    const otherTrustedAddress = '203.0.113.12'
    const firstHeaders = requestHeaders(trustedAddress, '198.51.100.1')
    const secondHeaders = requestHeaders(trustedAddress, '192.0.2.77')
    trackAddress(trustedAddress, '198.51.100.1')
    trackAddress(trustedAddress, '192.0.2.77')
    trackAddress(otherTrustedAddress)
    const limiterA = createSignupRateLimiter({ max: 2, windowSeconds: 60, db: clientA, env })
    const limiterB = createSignupRateLimiter({ max: 2, windowSeconds: 60, db: clientB, env })

    await expect(limiterA.check(firstHeaders)).resolves.toMatchObject({ allowed: true })
    await expect(limiterB.check(secondHeaders)).resolves.toMatchObject({ allowed: true })
    const sharedBucketRefusal = await limiterA.check(requestHeaders(trustedAddress, '192.0.2.88'))
    expect(sharedBucketRefusal).toMatchObject({ allowed: false })
    expect(sharedBucketRefusal.retryAfterSeconds).toBeGreaterThanOrEqual(1)

    await expect(limiterB.check(requestHeaders(otherTrustedAddress))).resolves.toMatchObject({ allowed: true })
    const sharedKey = signupSourceKey(firstHeaders, env)
    const sharedBucket = await clientA.rateLimitBucket.findUnique({ where: { key: sharedKey } })
    // Refused attempts are counted too (original contract): 2 allowed + 1 refused.
    expect(sharedBucket).toMatchObject({ count: 3 })
  })

  it('reopens the fixed window on the other instance after the injected clock advances', async () => {
    const address = '203.0.113.13'
    const headers = requestHeaders(address)
    trackAddress(address)
    const clock = controllableClock(1_800_000_000_000)
    const limiterA = createSignupRateLimiter({
      max: 1,
      windowSeconds: 10,
      db: clientA,
      now: clock.now,
      env,
    })
    const limiterB = createSignupRateLimiter({
      max: 1,
      windowSeconds: 10,
      db: clientB,
      now: clock.now,
      env,
    })

    await expect(limiterA.check(headers)).resolves.toMatchObject({ allowed: true })
    const refused = await limiterB.check(headers)
    expect(refused).toMatchObject({ allowed: false })
    expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1)

    clock.set(clock.now() + 10_001)
    await expect(limiterB.check(headers)).resolves.toMatchObject({ allowed: true })
    const bucket = await clientA.rateLimitBucket.findUnique({
      where: { key: signupSourceKey(headers, env) },
    })
    expect(bucket).toMatchObject({ count: 1, windowStart: new Date(clock.now()) })
  })

  it('rejects invalid trusted proxy hop configuration closed', async () => {
    const limiter = createSignupRateLimiter({
      max: 1,
      windowSeconds: 60,
      db: clientA,
      env: { ZURI_TRUSTED_PROXY_HOPS: 'abc' },
    })

    await expect(limiter.check(requestHeaders('203.0.113.14')))
      .rejects.toMatchObject({ message: 'RATE_LIMIT_CONFIGURATION_INVALID' })
  })
})
