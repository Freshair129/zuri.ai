import { describe, expect, it, vi } from 'vitest'
import { exitCodeFor, main, parseArgs } from '../../../scripts/sweep-expired-auth-rows.mjs'

// @req FR-094, FR-095, FR-104, FR-224 — the operator command that sweeps expired authentication rows
// @spec SEC-018, SEC-008, ADR-058
// @tested tests/unit/identity/sweep-expired-auth-rows-cli.test.js

const NOW = new Date('2026-12-18T00:00:00.000Z')

function mockDb({ eligible = 0 } = {}) {
  const model = () => ({
    count: vi.fn(async () => eligible),
    findMany: vi.fn(async () => []),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  })
  return {
    rateLimitBucket: model(),
    passwordResetToken: model(),
    session: model(),
    auditEvent: { create: vi.fn(async ({ data }) => ({ id: 'audit-1', ...data })) },
  }
}

describe('sweep-expired-auth-rows CLI', () => {
  it('defaults to a dry run and accepts only its documented options', () => {
    expect(parseArgs([])).toEqual({ write: false })
    expect(parseArgs(['--write'])).toEqual({ write: true })
    expect(parseArgs(['--write', '--batch-size', '1000', '--max-batches', '50']))
      .toEqual({ write: true, batchSize: 1000, maxBatchesPerTable: 50 })
    for (const argv of [['--force'], ['--dry-run'], ['--batch-size'], ['--batch-size', 'x'], ['--max-batches', '-1'], ['--batch-size', '1.5']]) {
      expect(() => parseArgs(argv)).toThrow(/EXPIRED_AUTH_ROWS_SWEEP_CLI_/)
    }
  })

  it('without --write only counts: no find, no delete, no audit row', async () => {
    const db = mockDb({ eligible: 4 })
    const log = vi.fn()
    const { report, exitCode } = await main([], { db, log, now: NOW })

    expect(report).toMatchObject({ dryRun: true, counts: { rateLimitBuckets: 4, passwordResetTokens: 4, sessions: 4 } })
    expect(exitCode).toBe(0)
    for (const table of ['rateLimitBucket', 'passwordResetToken', 'session']) {
      expect(db[table].count).toHaveBeenCalledTimes(1)
      expect(db[table].findMany).not.toHaveBeenCalled()
      expect(db[table].deleteMany).not.toHaveBeenCalled()
    }
    expect(db.auditEvent.create).not.toHaveBeenCalled()
    expect(JSON.parse(log.mock.calls[0][0]).dryRun).toBe(true)
  })

  it('with --write deletes by id with the eligibility predicate repeated, in the requested batch size', async () => {
    const db = mockDb()
    db.session.findMany = vi.fn()
      .mockResolvedValueOnce([{ id: 's1' }, { id: 's2' }])
      .mockResolvedValueOnce([{ id: 's3' }])
    db.session.deleteMany = vi.fn(async ({ where }) => ({ count: where.AND[1].id.in.length }))

    const { report, exitCode } = await main(['--write', '--batch-size', '2'], { db, log: vi.fn(), now: NOW })

    expect(db.session.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 2, select: { id: true } }))
    expect(db.session.deleteMany).toHaveBeenCalledTimes(2)
    expect(db.session.deleteMany.mock.calls[0][0].where.AND[0]).toBe(db.session.findMany.mock.calls[0][0].where)
    expect(report.counts).toEqual({ rateLimitBuckets: 0, passwordResetTokens: 0, sessions: 3 })
    expect(report.auditEventId).toBe('audit-1')
    expect(db.auditEvent.create).toHaveBeenCalledTimes(1)
    expect(exitCode).toBe(0)
  })

  it('exits 1 only when a table failed, not when a run was merely truncated', () => {
    expect(exitCodeFor({ failures: [], truncated: ['sessions'] })).toBe(0)
    expect(exitCodeFor({ failures: [{ table: 'sessions', code: 'TABLE_SWEEP_FAILED' }], truncated: [] })).toBe(1)
  })
})
