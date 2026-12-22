// @req FR-299 — the board and work list below 768px show one status at a time,
//   a proportion bar over all of them, three shortcut filters and the work
//   grouped by stream. Pure arithmetic over rows the page already loaded.
// @req FR-063 — the status order is WORK_STATUSES, so no status is unreachable.
// @spec ADR-125 D4 — presentation only; no status or rule is defined here.
// @tested tests/unit/work-board-phone.test.js
import { WORK_STATUSES } from '@/lib/validation/enums'

export function statusCounts(items) {
  const counts = Object.fromEntries(WORK_STATUSES.map((status) => [status, 0]))
  for (const item of items || []) if (item.status in counts) counts[item.status] += 1
  return counts
}

/** The status the board opens on: work in progress, else the first with work. */
export function defaultBoardStatus(counts) {
  if (counts.IN_PROGRESS) return 'IN_PROGRESS'
  return WORK_STATUSES.find((status) => counts[status]) || 'IN_PROGRESS'
}

/** The neighbouring status, or the same one at either end (no wrap-around). */
export function stepStatus(status, delta) {
  const at = WORK_STATUSES.indexOf(status)
  return WORK_STATUSES[Math.min(WORK_STATUSES.length - 1, Math.max(0, at + delta))]
}

/** A mostly horizontal drag of 50px or more: +1 next, -1 previous, 0 neither. */
export function swipeStep(dx, dy) {
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0
  return dx < 0 ? 1 : -1
}

export const WORK_CHIPS = [
  ['unfinished', 'ยังไม่เสร็จ', (item) => item.status !== 'DONE' && item.status !== 'CANCELLED'],
  ['blocked', 'ติดขัด', (item) => item.status === 'BLOCKED'],
  ['review', 'รอตรวจ', (item) => item.status === 'REVIEW'],
]

/** `chip` null shows every row. */
export function rowsForChip(items, chip) {
  const test = WORK_CHIPS.find(([key]) => key === chip)?.[2]
  return test ? items.filter(test) : items
}

/** Rows grouped by work stream, in the order each stream first appears. */
export function groupByStream(items, { withProject = false } = {}) {
  const groups = new Map()
  for (const item of items) {
    const stream = item.workstream
    const key = stream?.id || ''
    if (!groups.has(key)) {
      const name = stream?.name || 'ไม่มีกลุ่มงาน'
      const project = withProject ? stream?.project?.name || stream?.project?.code : null
      groups.set(key, { key, label: project ? `${project} · ${name}` : name, items: [] })
    }
    groups.get(key).items.push(item)
  }
  return [...groups.values()]
}
