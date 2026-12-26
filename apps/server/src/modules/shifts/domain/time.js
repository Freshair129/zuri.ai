// @req FR-315 — shift times are stored in UTC and written and shown in the
//   Branch time zone. Pure, no I/O.
// @spec ADR-132
// @tested tests/unit/shifts/shift-status.test.js
const formatter = (timeZone) => new Intl.DateTimeFormat('en-US', {
  timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

function wallClock(instant, timeZone) {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((part) => [part.type, part.value]))
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
}

export function isTimeZone(timeZone) {
  try {
    formatter(timeZone)
    return true
  } catch {
    return false
  }
}

/** The instant of `minute` minutes after local midnight of `date` (YYYY-MM-DD). Minutes past 1440 roll into the next day. */
export function zonedToUtc(date, minute, timeZone) {
  const local = Date.parse(`${date}T00:00:00Z`) + minute * 60_000
  let instant = local - (wallClock(new Date(local), timeZone) - local)
  instant = local - (wallClock(new Date(instant), timeZone) - instant)
  return new Date(instant)
}

export function localDate(instant, timeZone) {
  return new Date(wallClock(instant, timeZone)).toISOString().slice(0, 10)
}

export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** The Monday of the week holding `date`. */
export function weekStart(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, -((day + 6) % 7))
}
