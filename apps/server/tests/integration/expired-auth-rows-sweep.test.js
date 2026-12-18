import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import {
  AUTHENTICATION_RATE_LIMITS,
  CREDENTIAL_RATE_LIMITS,
  consumeRateLimit,
} from '@/modules/identity/rate-limit'
import { API_RATE_LIMIT_WINDOW_SECONDS } from '@/modules/identity/api-rate-limit'
import { SIGNUP_RATE_LIMIT_WINDOW_MS } from '@/modules/identity/signup-rate-limit'
import {
  EXPIRED_AUTH_ROWS_RETENTION,
  EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ACTION,
  EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY,
  expiredAuthRowsCutoffs,
  sweepExpiredAuthenticationRows,
} from '@/modules/identity/expired-auth-rows-sweep'

// @req FR-094, FR-095, FR-104, FR-224 — expired authentication rows are swept
//   conservatively: live rows and rows on a boundary survive, only old rows go.
// @spec SEC-018, SEC-008, ADR-058
// @tested tests/integration/expired-auth-rows-sweep.test.js

const NOW = new Date('2026-12-18T00:00:00.000Z')
const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const ago = ms => new Date(NOW.getTime() - ms)
const ahead = ms => new Date(NOW.getTime() + ms)

let person

async function wipe() {
  await prisma.rateLimitBucket.deleteMany({})
  await prisma.passwordResetToken.deleteMany({})
  await prisma.session.deleteMany({})
  await prisma.auditEvent.deleteMany({ where: { entityType: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY } })
}

// updatedAt is given explicitly so a row's age is exactly what the test says.
const bucket = (label, windowStart, updatedAt = windowStart) => prisma.rateLimitBucket
  .create({ data: { key: `TEST:${label}:${randomUUID()}`, windowStart, count: 5, updatedAt } })
  .then(row => ({ label, id: row.id, key: row.key }))

const resetToken = (label, { expiresAt, usedAt = null }) => prisma.passwordResetToken
  .create({ data: { personId: person.id, token: `hash-${label}-${randomUUID()}`, expiresAt, usedAt } })
  .then(row => ({ label, id: row.id }))

const session = (label, { expiresAt, status = 'ACTIVE', revokedAt = null }) => prisma.session
  .create({ data: { personId: person.id, tokenHash: `hash-${label}-${randomUUID()}`, expiresAt, status, revokedAt } })
  .then(row => ({ label, id: row.id }))

const present = async (model, rows) => {
  const found = await prisma[model].findMany({ where: { id: { in: rows.map(row => row.id) } }, select: { id: true } })
  const ids = new Set(found.map(row => row.id))
  return rows.filter(row => ids.has(row.id)).map(row => row.label).sort()
}

describe('expired authentication rows sweep', () => {
  beforeEach(async () => {
    await wipe()
    person ??= await prisma.person.create({ data: { code: `PSN-SWEEP-${randomUUID().slice(0, 8)}`, displayName: 'Sweep Fixture' } })
  })

  it('keeps live and boundary rate-limit buckets and removes only buckets past the retention', async () => {
    const rows = [
      await bucket('live', ago(5 * MINUTE)),
      await bucket('lockout-near-end', ago(14 * MINUTE + 59 * SECOND)),
      await bucket('just-inside-retention', ago(24 * HOUR - SECOND)),
      await bucket('exact-boundary', ago(24 * HOUR)),
      await bucket('future-dated', ahead(HOUR)),
      // Old window, but touched recently: never swept on windowStart alone.
      await bucket('old-window-touched-recently', ago(3 * DAY), ago(HOUR)),
      await bucket('just-past-retention', ago(24 * HOUR + SECOND)),
      await bucket('long-dead', ago(40 * DAY)),
    ]
    const report = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false })

    expect(report.counts.rateLimitBuckets).toBe(2)
    expect(await present('rateLimitBucket', rows)).toEqual([
      'exact-boundary', 'future-dated', 'just-inside-retention', 'live', 'lockout-near-end', 'old-window-touched-recently',
    ])
  })

  it('keeps live and boundary reset tokens and removes used or expired ones past seven days', async () => {
    const rows = [
      await resetToken('live', { expiresAt: ahead(HOUR) }),
      await resetToken('expired-yesterday', { expiresAt: ago(DAY) }),
      await resetToken('expired-just-inside', { expiresAt: ago(7 * DAY - SECOND) }),
      await resetToken('expired-exact-boundary', { expiresAt: ago(7 * DAY) }),
      await resetToken('used-recently', { expiresAt: ahead(HOUR), usedAt: ago(DAY) }),
      await resetToken('used-just-inside', { expiresAt: ahead(HOUR), usedAt: ago(7 * DAY - SECOND) }),
      await resetToken('used-exact-boundary', { expiresAt: ahead(HOUR), usedAt: ago(7 * DAY) }),
      await resetToken('expired-just-past', { expiresAt: ago(7 * DAY + SECOND) }),
      await resetToken('used-just-past', { expiresAt: ahead(HOUR), usedAt: ago(7 * DAY + SECOND) }),
      await resetToken('used-long-ago', { expiresAt: ago(20 * DAY), usedAt: ago(20 * DAY + HOUR) }),
    ]
    const report = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false })

    expect(report.counts.passwordResetTokens).toBe(3)
    expect(await present('passwordResetToken', rows)).toEqual([
      'expired-exact-boundary', 'expired-just-inside', 'expired-yesterday', 'live',
      'used-exact-boundary', 'used-just-inside', 'used-recently',
    ])
  })

  it('keeps live and boundary sessions and removes sessions expired or revoked past thirty days', async () => {
    const rows = [
      await session('live', { expiresAt: ahead(DAY) }),
      await session('expired-yesterday', { expiresAt: ago(DAY) }),
      await session('expired-just-inside', { expiresAt: ago(30 * DAY - SECOND) }),
      await session('expired-exact-boundary', { expiresAt: ago(30 * DAY) }),
      await session('revoked-recently', { expiresAt: ahead(DAY), status: 'REVOKED', revokedAt: ago(DAY) }),
      await session('revoked-just-inside', { expiresAt: ahead(DAY), status: 'REVOKED', revokedAt: ago(30 * DAY - SECOND) }),
      await session('revoked-exact-boundary', { expiresAt: ahead(DAY), status: 'REVOKED', revokedAt: ago(30 * DAY) }),
      // A REVOKED row with no revokedAt carries no age evidence, so it is judged only by expiresAt.
      await session('revoked-without-timestamp', { expiresAt: ahead(DAY), status: 'REVOKED' }),
      // An old revokedAt on a row that is not REVOKED is not a revocation.
      await session('active-with-stray-revokedAt', { expiresAt: ahead(DAY), revokedAt: ago(90 * DAY) }),
      await session('expired-just-past', { expiresAt: ago(30 * DAY + SECOND) }),
      await session('revoked-just-past', { expiresAt: ahead(DAY), status: 'REVOKED', revokedAt: ago(30 * DAY + SECOND) }),
      await session('revoked-and-expired-long-ago', { expiresAt: ago(100 * DAY), status: 'REVOKED', revokedAt: ago(120 * DAY) }),
    ]
    const report = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false })

    expect(report.counts.sessions).toBe(3)
    expect(await present('session', rows)).toEqual([
      'active-with-stray-revokedAt', 'expired-exact-boundary', 'expired-just-inside', 'expired-yesterday', 'live',
      'revoked-exact-boundary', 'revoked-just-inside', 'revoked-recently', 'revoked-without-timestamp',
    ])
  })

  it('never touches the Person, their credential or existing audit rows', async () => {
    const credential = await prisma.personCredential.create({ data: { personId: person.id, passwordHash: 'fixture-hash' } })
    const priorAudit = await prisma.auditEvent.create({
      data: { entityType: 'SESSION', entityId: person.id, action: 'SESSIONS_REVOKED_LOGOUT_ALL', payloadJson: '{}', actorType: 'SYSTEM' },
    })
    await session('old', { expiresAt: ago(90 * DAY) })
    await resetToken('old', { expiresAt: ago(90 * DAY) })
    await bucket('old', ago(90 * DAY))

    await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false })

    expect(await prisma.person.findUnique({ where: { id: person.id } })).not.toBeNull()
    expect(await prisma.personCredential.findUnique({ where: { id: credential.id } })).not.toBeNull()
    expect(await prisma.auditEvent.findUnique({ where: { id: priorAudit.id } })).not.toBeNull()
    await prisma.auditEvent.delete({ where: { id: priorAudit.id } })
    await prisma.personCredential.delete({ where: { id: credential.id } })
  })

  it('a dry run (the default) counts every eligible row and deletes and records nothing', async () => {
    await bucket('old', ago(3 * DAY))
    await bucket('live', ago(MINUTE))
    await resetToken('old', { expiresAt: ago(8 * DAY) })
    await session('old', { expiresAt: ago(31 * DAY) })
    await session('revoked-old', { expiresAt: ahead(DAY), status: 'REVOKED', revokedAt: ago(31 * DAY) })

    const implicit = await sweepExpiredAuthenticationRows({ now: NOW })
    const explicit = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: true })

    for (const report of [implicit, explicit]) {
      expect(report).toMatchObject({
        dryRun: true,
        counts: { rateLimitBuckets: 1, passwordResetTokens: 1, sessions: 2 },
        batches: { rateLimitBuckets: 0, passwordResetTokens: 0, sessions: 0 },
        truncated: [],
        failures: [],
        auditEventId: null,
      })
    }
    expect(await prisma.rateLimitBucket.count()).toBe(2)
    expect(await prisma.passwordResetToken.count()).toBe(1)
    expect(await prisma.session.count()).toBe(2)
    expect(await prisma.auditEvent.count({ where: { entityType: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY } })).toBe(0)
  })

  it('a real run deletes, records one count-only audit event, and a rerun is a no-op', async () => {
    const live = await bucket('live', ago(MINUTE))
    await bucket('old', ago(3 * DAY))
    await resetToken('old', { expiresAt: ago(8 * DAY) })
    await session('old', { expiresAt: ago(31 * DAY) })

    const first = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false })
    expect(first).toMatchObject({ dryRun: false, counts: { rateLimitBuckets: 1, passwordResetTokens: 1, sessions: 1 }, failures: [], truncated: [] })
    expect(first.auditEventId).toEqual(expect.any(String))

    const events = await prisma.auditEvent.findMany({ where: { entityType: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY } })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ id: first.auditEventId, action: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ACTION, actorType: 'SYSTEM' })
    const payload = JSON.parse(events[0].payloadJson)
    expect(payload).toMatchObject({ counts: { rateLimitBuckets: 1, passwordResetTokens: 1, sessions: 1 }, truncated: [] })
    // Counts only: no bucket key, token hash, session id or Person id is recorded.
    expect(events[0].payloadJson).not.toContain(live.key)
    expect(events[0].payloadJson).not.toContain(person.id)
    expect(await present('rateLimitBucket', [live])).toEqual(['live'])

    const second = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false })
    expect(second).toMatchObject({ counts: { rateLimitBuckets: 0, passwordResetTokens: 0, sessions: 0 }, auditEventId: null })
    expect(await prisma.auditEvent.count({ where: { entityType: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY } })).toBe(1)
  })

  it('deletes in bounded batches and reports truncation when the per-table cap is reached', async () => {
    for (let i = 0; i < 7; i += 1) await bucket(`old-${i}`, ago(3 * DAY + i * MINUTE))
    await bucket('live', ago(MINUTE))

    const capped = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false, batchSize: 3, maxBatchesPerTable: 2 })
    expect(capped.counts.rateLimitBuckets).toBe(6)
    expect(capped.batches.rateLimitBuckets).toBe(2)
    expect(capped.truncated).toEqual(['rateLimitBuckets'])
    expect(await prisma.rateLimitBucket.count()).toBe(2)

    const resumed = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false, batchSize: 3, maxBatchesPerTable: 2 })
    expect(resumed.counts.rateLimitBuckets).toBe(1)
    expect(resumed.truncated).toEqual([])
    expect(await prisma.rateLimitBucket.count()).toBe(1)
  })

  it('splits an uncapped run across batches of the requested size', async () => {
    for (let i = 0; i < 7; i += 1) await session(`old-${i}`, { expiresAt: ago(40 * DAY + i * MINUTE) })
    await session('live', { expiresAt: ahead(DAY) })

    const report = await sweepExpiredAuthenticationRows({ now: NOW, dryRun: false, batchSize: 3 })
    expect(report.counts.sessions).toBe(7)
    expect(report.batches.sessions).toBe(3)
    expect(report.truncated).toEqual([])
    expect(await prisma.session.count()).toBe(1)
  })

  it('reports a failing table, still sweeps the others, and records the failure by code only', async () => {
    await bucket('old', ago(3 * DAY))
    await session('old', { expiresAt: ago(40 * DAY) })
    await resetToken('old', { expiresAt: ago(8 * DAY) })
    const db = {
      rateLimitBucket: prisma.rateLimitBucket,
      session: prisma.session,
      auditEvent: prisma.auditEvent,
      passwordResetToken: {
        findMany: async () => { throw new Error('boom: secret detail') },
        deleteMany: (...args) => prisma.passwordResetToken.deleteMany(...args),
        count: (...args) => prisma.passwordResetToken.count(...args),
      },
    }

    const report = await sweepExpiredAuthenticationRows({ db, now: NOW, dryRun: false })
    expect(report.failures).toEqual([{ table: 'passwordResetTokens', code: 'TABLE_SWEEP_FAILED' }])
    expect(report.counts).toEqual({ rateLimitBuckets: 1, passwordResetTokens: 0, sessions: 1 })
    expect(await prisma.passwordResetToken.count()).toBe(1)
    const event = await prisma.auditEvent.findUnique({ where: { id: report.auditEventId } })
    expect(event.payloadJson).not.toContain('secret detail')
    expect(JSON.parse(event.payloadJson).failures).toEqual([{ table: 'passwordResetTokens', code: 'TABLE_SWEEP_FAILED' }])
  })

  it('rejects invalid options before touching the database', async () => {
    for (const options of [{ batchSize: 0 }, { batchSize: 5001 }, { batchSize: 1.5 }, { maxBatchesPerTable: 0 }, { maxBatchesPerTable: 'x' }, { now: 'yesterday' }]) {
      await expect(sweepExpiredAuthenticationRows({ ...options, dryRun: false })).rejects.toMatchObject({ code: 'EXPIRED_AUTH_ROWS_SWEEP_OPTION_INVALID' })
    }
  })

  describe('rate-limit lockouts', () => {
    it('does not clear a lockout that is still inside its window', async () => {
      const key = `AUTH_RATE_LIMIT:LOGIN:IDENTIFIER_ADDRESS:test:${randomUUID()}`
      const { limit, windowSeconds } = AUTHENTICATION_RATE_LIMITS.passwordLogin.identifierAddress
      const clock = { at: NOW.getTime() }
      const consume = () => consumeRateLimit({ key, limit, windowSeconds, now: () => new Date(clock.at) })
      for (let i = 0; i < limit; i += 1) await consume()
      await expect(consume()).rejects.toMatchObject({ code: 'CREDENTIAL_RATE_LIMITED' })
      // updatedAt is stamped with the wall clock; pin it to the fixture clock so the
      // row's age is judged on windowStart alone, which is the case under test.
      await prisma.rateLimitBucket.update({ where: { key }, data: { updatedAt: NOW } })

      // Sweep at every instant up to a whole day past the window start: still locked.
      for (const offset of [0, windowSeconds * SECOND, 6 * HOUR, 24 * HOUR]) {
        await sweepExpiredAuthenticationRows({ now: new Date(NOW.getTime() + offset), dryRun: false })
        expect(await prisma.rateLimitBucket.findUnique({ where: { key } })).not.toBeNull()
      }
      // And the limiter itself still refuses until the window really ends.
      clock.at = NOW.getTime() + windowSeconds * SECOND - 1000
      await expect(consume()).rejects.toMatchObject({ code: 'CREDENTIAL_RATE_LIMITED' })

      await sweepExpiredAuthenticationRows({ now: new Date(NOW.getTime() + 24 * HOUR + SECOND), dryRun: false })
      expect(await prisma.rateLimitBucket.findUnique({ where: { key } })).toBeNull()
    })

    it('retains buckets for at least twice the longest window any limiter declares', () => {
      const windows = [
        ...Object.values(CREDENTIAL_RATE_LIMITS).map(entry => entry.windowSeconds),
        ...Object.values(AUTHENTICATION_RATE_LIMITS).flatMap(group => Object.values(group).map(entry => entry.windowSeconds)),
        SIGNUP_RATE_LIMIT_WINDOW_MS / 1000,
        API_RATE_LIMIT_WINDOW_SECONDS,
      ]
      expect(windows.length).toBeGreaterThan(6)
      const longestMs = Math.max(...windows) * 1000
      // If this fails, a limiter gained a longer window: lengthen the retention
      // (do not shorten this assertion), or its lockouts could be swept early.
      expect(EXPIRED_AUTH_ROWS_RETENTION.rateLimitBucketMs).toBeGreaterThanOrEqual(2 * longestMs)
    })
  })

  it('derives strict cut-offs from the retention constants', () => {
    const cutoffs = expiredAuthRowsCutoffs(NOW)
    expect(cutoffs.rateLimitBucket).toEqual(ago(24 * HOUR))
    expect(cutoffs.passwordResetToken).toEqual(ago(7 * DAY))
    expect(cutoffs.session).toEqual(ago(30 * DAY))
  })
})
