// @req FR-309 — pure availability rules: half-open intervals, the resource tree,
//   pool peaks and service windows. No I/O; the services own every read and write.
// @spec ADR-130 sections 3 and 4
// @tested tests/integration/fr309-bookable-resources.test.js
import { POOL_RESOURCE_KINDS } from '@/lib/validation/enums'

export const BOOKING_TIME_ZONE = 'Asia/Bangkok'
const FOREVER = 8.64e15
const DAY_MS = 86400000

export const isPool = (resource) => POOL_RESOURCE_KINDS.includes(resource.kind)

/** [aStart, aEnd) meets [bStart, bEnd). A null end means "until further notice". */
export function overlaps(aStart, aEnd, bStart, bEnd) {
  const ends = (value) => (value ? +value : FOREVER)
  return +aStart < ends(bEnd) && +bStart < ends(aEnd)
}

/** Parents of `id`, nearest first. */
export function ancestorIds(byId, id) {
  const chain = []
  let parent = byId.get(id)?.parentResourceId
  while (parent && byId.has(parent) && !chain.includes(parent)) {
    chain.push(parent)
    parent = byId.get(parent).parentResourceId
  }
  return chain
}

export function descendantIds(byId, id) {
  return [...byId.keys()].filter((candidate) => ancestorIds(byId, candidate).includes(id))
}

/** The one global write-lock order: depth ascending (roots first), then id. */
export function lockOrder(byId, ids) {
  return [...new Set(ids)].sort((a, b) =>
    ancestorIds(byId, a).length - ancestorIds(byId, b).length || (a < b ? -1 : a > b ? 1 : 0))
}

/** The highest total quantity in use at any instant of [start, end). */
export function peakQuantity(claims, start, end) {
  const live = claims.filter((claim) => overlaps(claim.startAt, claim.endAt, start, end))
  const instants = [+start, ...live.map((claim) => +claim.startAt).filter((value) => value > +start)]
  return instants.reduce((peak, instant) => Math.max(peak, live
    .filter((claim) => +claim.startAt <= instant && (!claim.endAt || instant < +claim.endAt))
    .reduce((sum, claim) => sum + claim.quantity, 0)), 0)
}

/** The tables a node stands for: its descendant tables, or itself. */
export function tablesUnder(byId, id) {
  const below = descendantIds(byId, id).map((child) => byId.get(child)).filter((child) => child.kind === 'TABLE')
  return below.length ? below : [byId.get(id)]
}

const localParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: BOOKING_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function localDayMinute(date) {
  const parts = Object.fromEntries(localParts.formatToParts(date).map((part) => [part.type, part.value]))
  return { serviceDay: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) }
}

/**
 * Whether [startAt, endAt) sits inside one opening window. A serviceDay row
 * replaces the weekday rows of that day; a window may run past midnight, so the
 * previous day's windows are tried too. No rows at all means unrestricted.
 */
export function withinServiceHours(rows, startAt, endAt) {
  if (!rows.length) return true
  const { serviceDay, minute } = localDayMinute(startAt)
  const length = (+endAt - +startAt) / 60000
  const noon = Date.parse(`${serviceDay}T12:00:00Z`)
  return [0, 1].some((daysBack) => {
    const day = new Date(noon - daysBack * DAY_MS)
    const key = day.toISOString().slice(0, 10)
    const dated = rows.filter((row) => row.serviceDay === key)
    const windows = dated.length ? dated : rows.filter((row) => !row.serviceDay && row.weekday === day.getUTCDay())
    const from = minute + daysBack * 1440
    return windows.some((row) => !row.closed && from >= row.opensMinute && from < row.closesMinute && from + length <= row.closesMinute)
  })
}
