// @req FR-094, FR-095 — bounded retention for expired and revoked `Session` rows.
// @req FR-104 — bounded retention for used and expired `PasswordResetToken` rows.
// @req FR-224 — bounded retention for `RateLimitBucket` rows whose fixed window is long over.
// @spec SEC-018, SEC-008, ADR-058 (a table, not Redis), ADR-045
// @tested tests/integration/expired-auth-rows-sweep.test.js, tests/unit/identity/sweep-expired-auth-rows-cli.test.js
//
// The three tables below only ever grew: a login attempt, a reset, or a session
// left one row behind and nothing removed it (the signup and general-API limiters
// prune only their own key prefixes, opportunistically, in-process). This is the
// operator sweep that removes the rows no decision can still depend on.
//
// It deletes OPERATIONAL rows only. It never touches Person, credentials, grants,
// memberships, MFA factors, passkeys, invites or AuditEvent.
//
// What "no decision can still depend on" means for each table, and why each rule
// is conservative:
//
//   RateLimitBucket    The row stores `windowStart` but not the window length, so a
//                      sweep cannot know when an arbitrary bucket's window ends.
//                      It therefore keeps every bucket whose `windowStart` OR
//                      `updatedAt` is inside a fixed 24 hour retention, which is 96
//                      times the longest window any limiter declares (15 minutes).
//                      A bucket still inside its window — i.e. a live lockout — is
//                      always newer than that, so a lockout cannot be cleared early.
//                      The unit test pins retention against every declared window,
//                      so a future limiter with a longer window fails that test
//                      instead of silently outliving this constant.
//   PasswordResetToken Deleted 7 days after `usedAt`, or 7 days after `expiresAt`.
//                      A live (unused, unexpired) token is never matched, and a
//                      deleted token answers the consumer the same way a used or
//                      expired one does (INVALID_OR_EXPIRED_TOKEN).
//   Session            Deleted 30 days after `expiresAt`, or 30 days after
//                      `revokedAt` for a REVOKED row. The persisted runtime treats
//                      a missing row exactly like a revoked or expired one
//                      (session-port: no live row, not authenticated), so removal
//                      cannot re-admit anything. No table has a foreign key to
//                      Session (checked against prisma/schema.prisma; the
//                      `sessionId` columns elsewhere are plain correlation
//                      strings), so there is nothing to cascade or orphan, and the
//                      audit trail for revocations lives in AuditEvent, not here.
//
// Every cut is strict (`<`): a row exactly on a boundary is kept.
//
// Deletion is batched (find a bounded page of ids, then delete exactly those ids
// with the eligibility predicate repeated, so a row that became live between the
// two statements is not deleted) and idempotent: a second run finds nothing.
// A per-table batch cap bounds a single run; `truncated` says more remains.
//
// Relative imports with explicit extensions, not the `@/` alias, because the
// operator CLI loads this module under plain Node (like mfa-secret-reseal.js).

import prisma from '../../lib/db.js'
import { recordAudit } from '../project-manager/application/audit.js'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

export const EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY = 'AUTHENTICATION_ROW_SWEEP'
export const EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ACTION = 'EXPIRED_AUTHENTICATION_ROWS_SWEPT'

export const EXPIRED_AUTH_ROWS_RETENTION = Object.freeze({
  rateLimitBucketMs: 24 * HOUR_MS,
  passwordResetTokenMs: 7 * DAY_MS,
  sessionMs: 30 * DAY_MS,
})

export const EXPIRED_AUTH_ROWS_SWEEP_DEFAULTS = Object.freeze({
  batchSize: 500,
  maxBatchesPerTable: 200,
})

const MAX_BATCH_SIZE = 5000
const MAX_BATCHES_PER_TABLE = 10_000

function positiveInteger(value, name, max) {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    const error = new Error(`EXPIRED_AUTH_ROWS_SWEEP_OPTION_INVALID — ${name} must be an integer between 1 and ${max}`)
    error.code = 'EXPIRED_AUTH_ROWS_SWEEP_OPTION_INVALID'
    throw error
  }
  return value
}

function safeFailureCode(error) {
  return /^[A-Z][A-Z0-9_]{1,63}$/.test(error?.code || '') ? error.code : 'TABLE_SWEEP_FAILED'
}

/** The three strict cut-off instants for a run at `now`. */
export function expiredAuthRowsCutoffs(now = new Date()) {
  const at = now.getTime()
  return {
    rateLimitBucket: new Date(at - EXPIRED_AUTH_ROWS_RETENTION.rateLimitBucketMs),
    passwordResetToken: new Date(at - EXPIRED_AUTH_ROWS_RETENTION.passwordResetTokenMs),
    session: new Date(at - EXPIRED_AUTH_ROWS_RETENTION.sessionMs),
  }
}

/** The eligibility predicates, exported so tests assert the exact criteria. */
export function expiredAuthRowsWhere(cutoffs) {
  return {
    rateLimitBuckets: {
      // Both clocks: a bucket touched recently is never swept even if its window
      // start is old (it cannot be today, since a fixed window resets windowStart
      // on its first request after expiry, but the sweep does not rely on that).
      windowStart: { lt: cutoffs.rateLimitBucket },
      updatedAt: { lt: cutoffs.rateLimitBucket },
    },
    passwordResetTokens: {
      OR: [
        { usedAt: { lt: cutoffs.passwordResetToken } },
        { expiresAt: { lt: cutoffs.passwordResetToken } },
      ],
    },
    sessions: {
      OR: [
        { expiresAt: { lt: cutoffs.session } },
        { status: 'REVOKED', revokedAt: { lt: cutoffs.session } },
      ],
    },
  }
}

async function sweepTable(model, where, { dryRun, batchSize, maxBatches }) {
  if (dryRun) return { count: await model.count({ where }), batches: 0, truncated: false }

  let deleted = 0
  let batches = 0
  while (true) {
    if (batches >= maxBatches) return { count: deleted, batches, truncated: true }
    const page = await model.findMany({ where, select: { id: true }, take: batchSize })
    if (page.length === 0) break
    const result = await model.deleteMany({ where: { AND: [where, { id: { in: page.map(row => row.id) } }] } })
    deleted += result.count
    batches += 1
    // A short page is the last page; zero deleted from a non-empty page means every
    // candidate stopped being eligible between the two statements, so stop rather
    // than spin on rows this run cannot remove.
    if (page.length < batchSize || result.count === 0) break
  }
  return { count: deleted, batches, truncated: false }
}

/**
 * Sweep expired authentication rows.
 *
 * Defaults to a dry run: nothing is deleted unless `dryRun` is explicitly `false`.
 *
 * @param {object} [options]
 * @param {object} [options.db] Prisma client
 * @param {Date} [options.now] clock, injectable so tests need not sleep
 * @param {boolean} [options.dryRun=true] count only
 * @param {number} [options.batchSize=500] rows per delete statement (1..5000)
 * @param {number} [options.maxBatchesPerTable=200] statements per table per run
 * @returns {Promise<{dryRun: boolean, ranAt: string, retentionMs: object,
 *   counts: {rateLimitBuckets: number, passwordResetTokens: number, sessions: number},
 *   batches: object, truncated: string[], failures: Array<{table: string, code: string}>,
 *   auditEventId: string|null}>}
 *   `counts` are rows that WOULD be deleted (dry run) or WERE deleted.
 */
export async function sweepExpiredAuthenticationRows({
  db = prisma,
  now = new Date(),
  dryRun = true,
  batchSize = EXPIRED_AUTH_ROWS_SWEEP_DEFAULTS.batchSize,
  maxBatchesPerTable = EXPIRED_AUTH_ROWS_SWEEP_DEFAULTS.maxBatchesPerTable,
} = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw Object.assign(new Error('EXPIRED_AUTH_ROWS_SWEEP_OPTION_INVALID — now must be a valid Date'), { code: 'EXPIRED_AUTH_ROWS_SWEEP_OPTION_INVALID' })
  }
  positiveInteger(batchSize, 'batchSize', MAX_BATCH_SIZE)
  positiveInteger(maxBatchesPerTable, 'maxBatchesPerTable', MAX_BATCHES_PER_TABLE)

  const cutoffs = expiredAuthRowsCutoffs(now)
  const where = expiredAuthRowsWhere(cutoffs)
  const tables = [
    ['rateLimitBuckets', db.rateLimitBucket],
    ['passwordResetTokens', db.passwordResetToken],
    ['sessions', db.session],
  ]

  const counts = { rateLimitBuckets: 0, passwordResetTokens: 0, sessions: 0 }
  const batches = {}
  const truncated = []
  const failures = []
  for (const [name, model] of tables) {
    try {
      const result = await sweepTable(model, where[name], { dryRun, batchSize, maxBatches: maxBatchesPerTable })
      counts[name] = result.count
      batches[name] = result.batches
      if (result.truncated) truncated.push(name)
    } catch (error) {
      // Rows already deleted by earlier batches stay deleted; the failed table is
      // reported and the others still run. A rerun resumes (idempotent).
      failures.push({ table: name, code: safeFailureCode(error) })
    }
  }

  const summary = {
    dryRun,
    ranAt: now.toISOString(),
    retentionMs: { ...EXPIRED_AUTH_ROWS_RETENTION },
    counts,
    batches,
    truncated,
    failures,
    auditEventId: null,
  }
  if (dryRun) return summary

  const total = counts.rateLimitBuckets + counts.passwordResetTokens + counts.sessions
  // One audit row per run that changed something or failed; a run that found
  // nothing writes nothing, so a frequent schedule does not grow AuditEvent.
  if (total > 0 || failures.length > 0) {
    const event = await recordAudit(db, {
      entityType: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ENTITY,
      entityId: `expired-auth-rows-sweep:${summary.ranAt}`,
      action: EXPIRED_AUTH_ROWS_SWEEP_AUDIT_ACTION,
      actorType: 'SYSTEM',
      // Counts and retention only — never a key, token hash, session id or Person id.
      payload: {
        ranAt: summary.ranAt,
        retentionMs: summary.retentionMs,
        counts,
        truncated,
        ...(failures.length ? { failures } : {}),
      },
    })
    summary.auditEventId = event.id
  }
  return summary
}
