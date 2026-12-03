// @req FR-005, FR-009, FR-086 — the ONE Thai date helper and the ONE currency
// helper for owner-facing Project Manager screens. Replaces ad-hoc
// toLocaleDateString()/toLocaleString() calls whose output depended on the
// browser locale ("12/18/2026", "3/12/2569", "Nov 30, 2026").
// @spec NFR-008 — display only; stored timestamps and amounts are unchanged.
// @tested tests/unit/presentation-format-th.test.js

const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const EMPTY = '—'

function toDate(value) {
  if (value == null || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

// Calendar parts are read in Asia/Bangkok so the same instant renders the same
// day for every viewer (and in tests), whatever the machine's time zone is.
function bangkokParts(date) {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000)
  return {
    day: shifted.getUTCDate(),
    month: shifted.getUTCMonth(),
    year: shifted.getUTCFullYear(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  }
}

/** "18 ธ.ค. 2569" (Buddhist Era). Returns "—" for a missing/invalid value. */
export function formatDateTh(value, { withTime = false } = {}) {
  const date = toDate(value)
  if (!date) return EMPTY
  const p = bangkokParts(date)
  const base = `${p.day} ${MONTHS_TH[p.month]} ${p.year + 543}`
  if (!withTime) return base
  return `${base} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')} น.`
}

/** "3 พ.ย. 2569 – 18 ธ.ค. 2569"; a single bound renders alone. */
export function formatDateRangeTh(start, end) {
  const from = toDate(start)
  const to = toDate(end)
  if (from && to) return `${formatDateTh(from)} – ${formatDateTh(to)}`
  if (from || to) return formatDateTh(from || to)
  return EMPTY
}

/** Plain number with thousands separators: formatNumberTh(150000) -> "150,000". Non-numeric input is returned as typed. */
export function formatNumberTh(value) {
  if (value == null || value === '') return EMPTY
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/**
 * Baht with thousands separators: formatMoneyTh(63000) -> "฿63,000".
 * Whole amounts drop the satang; fractional amounts keep two decimals.
 * Returns "—" for null/undefined/non-numeric input (never a fake "฿0").
 */
export function formatMoneyTh(amount) {
  if (amount == null || amount === '') return EMPTY
  const n = Number(amount)
  if (!Number.isFinite(n)) return EMPTY
  const whole = Number.isInteger(n)
  const text = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })
  return `${n < 0 ? '-' : ''}฿${text}`
}
