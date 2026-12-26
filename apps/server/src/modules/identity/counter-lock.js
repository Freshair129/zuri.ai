// @req FR-301 — the one definition of "this Session is locked or PIN-only".
// @spec SDD-115, ADR-127
// @tested tests/unit/identity/pos-screen-lock-rules.test.js, tests/integration/pos-screen-lock.test.js
//
// Pure and import-free: the session port and every other reader of a Session row
// apply these, so there is no second opinion about what "locked" means.

export const PIN_ASSURANCE = 'PIN'
export const COUNTER_LOCK_GRACE_SECONDS = 15
export const COUNTER_IDLE_SECONDS = Object.freeze({ min: 30, default: 60, max: 900 })
export const COUNTER_WARNING_SECONDS = 10

/** The latest activity time that still counts as idle-expired for this idle limit. */
export function counterIdleCutoff(idleSeconds, now = Date.now()) {
  return new Date(now - (idleSeconds + COUNTER_LOCK_GRACE_SECONDS) * 1000)
}

export function isCounterIdleExpired(row, now = Date.now()) {
  if (!row?.counterBusinessId) return false
  const activity = row.counterActivityAt ? new Date(row.counterActivityAt).getTime() : Number.NaN
  // A counter with no readable activity or limit is locked, never open.
  if (!Number.isFinite(activity) || !(row.counterIdleSeconds > 0)) return true
  return activity < counterIdleCutoff(row.counterIdleSeconds, now).getTime()
}

export function isSessionLocked(row, now = Date.now()) {
  return Boolean(row?.lockedAt) || isCounterIdleExpired(row, now)
}

/** May this row stand for a fully signed-in person? False for PIN and locked rows. */
export function isUnrestrictedSession(row, now = Date.now()) {
  return Boolean(row) && row.assurance !== PIN_ASSURANCE && !isSessionLocked(row, now)
}
