// @req FR-315 — live status is computed from the schedule, the punches and
//   server time, and never stored. Lateness counts from the shift start once the
//   grace is used up; a colleague sees neither it nor the punch times.
// @req FR-316 — a punch that a correction replaced no longer counts, and a
//   missing clock-out is reported, never guessed.
// @spec ADR-132 D4, D5
// @tested tests/unit/shifts/shift-status.test.js
const minutesBetween = (from, to) => Math.floor((to - from) / 60_000)

export function effectivePunches(punches = []) {
  const replaced = new Set(punches.map((punch) => punch.replacesId).filter(Boolean))
  return punches.filter((punch) => !replaced.has(punch.id)).sort((a, b) => a.at - b.at)
}

// Which punch each punch may follow; `NONE` is the start of a shift.
const MAY_FOLLOW = { IN: ['NONE'], BREAK_START: ['IN', 'BREAK_END'], BREAK_END: ['BREAK_START'], OUT: ['IN', 'BREAK_END'] }

/** The first punch that does not follow from the one before it, or null. */
export function punchSequenceError(punches) {
  let last = 'NONE'
  for (const punch of effectivePunches(punches)) {
    if (!MAY_FOLLOW[punch.type]?.includes(last)) return { after: last, type: punch.type }
    last = punch.type
  }
  return null
}

function breakMinutesTaken(punches, now) {
  let total = 0
  let started = null
  for (const punch of punches) {
    if (punch.type === 'BREAK_START') started = punch.at
    if (punch.type === 'BREAK_END' && started) {
      total += minutesBetween(started, punch.at)
      started = null
    }
  }
  return { total: total + (started ? minutesBetween(started, now) : 0), started }
}

/**
 * @returns `{ code, minutes?, lateMinutes, breakTaken? }` — `minutes` is what the
 * code counts: until the start, since the start, left, over, or on break.
 */
export function shiftStatus(shift, punches, now, policy) {
  const list = effectivePunches(punches)
  const first = list.find((punch) => punch.type === 'IN')
  const out = list.find((punch) => punch.type === 'OUT')
  const delay = minutesBetween(shift.startAt, first ? first.at : now)
  const late = delay > 0 && delay >= policy.graceMinutes ? delay : 0

  if (!first) {
    if (now < shift.startAt) return { code: 'UPCOMING', minutes: Math.ceil((shift.startAt - now) / 60_000), lateMinutes: 0 }
    if (now >= shift.endAt) return { code: 'MISSING', lateMinutes: 0 }
    return late ? { code: 'NOT_ARRIVED', minutes: delay, lateMinutes: late } : { code: 'DUE', minutes: delay, lateMinutes: 0 }
  }
  if (out) return { code: 'DONE', lateMinutes: late }
  const rest = breakMinutesTaken(list, now)
  if (rest.started) {
    const over = rest.total - shift.breakMinutes
    return over > 0
      ? { code: 'BREAK_OVER', minutes: over, lateMinutes: late }
      : { code: 'ON_BREAK', minutes: rest.total, lateMinutes: late }
  }
  if (now >= shift.endAt) return { code: 'OVERDUE_OUT', minutes: minutesBetween(shift.endAt, now), lateMinutes: late }
  const left = Math.ceil((shift.endAt - now) / 60_000)
  return { code: left <= policy.endingSoonMinutes ? 'ENDING_SOON' : 'WORKING', minutes: left, lateMinutes: late }
}

/** What someone who is neither a shift manager nor the person may learn. */
export function redactForColleague({ code, minutes }) {
  if (['DUE', 'NOT_ARRIVED', 'MISSING'].includes(code)) return { code: 'NOT_STARTED' }
  if (code === 'BREAK_OVER' || code === 'ON_BREAK') return { code: 'ON_BREAK' }
  if (code === 'OVERDUE_OUT') return { code: 'WORKING' }
  if (code === 'DONE') return { code }
  return { code, minutes }
}
