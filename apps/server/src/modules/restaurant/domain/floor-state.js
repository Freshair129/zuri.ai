// @req FR-311, FR-312 — table states and staff on duty are computed overlays,
//   never stored in a plan version.
// @spec ADR-130 sections 3 and 7, ADR-131
// @tested tests/unit/restaurant-floor-domain.test.js
import { ancestorIds, isPool, overlaps } from '@/modules/booking/domain/availability'

export const RESERVED_SOON_MINUTES = 75

/** State words and symbols: a state is never shown by colour alone. */
export const TABLE_STATES = {
  FREE: { th: 'ว่าง', icon: '○', color: '#5fae86', ink: '#0d3b26' },
  BUSY: { th: 'มีลูกค้า', icon: '●', color: '#c8401f', ink: '#ffffff' },
  RESERVED: { th: 'จองไว้', icon: '◷', color: '#f0b429', ink: '#3b2a00' },
  CLEARING: { th: 'รอเก็บโต๊ะ', icon: '✦', color: '#6d5bb0', ink: '#ffffff' },
  HELD: { th: 'กันไว้', icon: '⊘', color: '#93a4b3', ink: '#14212c' },
  OUT_OF_USE: { th: 'งดใช้', icon: '✕', color: '#5b6472', ink: '#ffffff' },
}

/**
 * The state of every non-pool resource at `now`.
 * @param sessions OPEN and CLEARING table sessions
 * @param allocations live allocations plus those of the given sessions
 */
export function resourceStates({ resources, sessions, allocations, blocks, now }) {
  const tree = new Map(resources.map((row) => [row.id, row]))
  const sessionById = new Map(sessions.map((row) => [row.id, row]))
  const soon = new Date(+now + RESERVED_SOON_MINUTES * 60000)
  const open = allocations.filter((row) => row.holderType === 'TABLE_SESSION' && !row.releasedAt && sessionById.get(row.holderId)?.status === 'OPEN')
  const clearing = allocations.filter((row) => {
    const session = sessionById.get(row.holderId)
    return session?.status === 'CLEARING' && row.releasedAt && +row.releasedAt === +session.closedAt
  })
  const reservations = allocations
    .filter((row) => row.holderType === 'RESERVATION' && !row.releasedAt && +row.endAt > +now)
    .sort((a, b) => a.startAt - b.startAt)
  const states = {}
  for (const resource of resources) {
    if (isPool(resource)) continue
    const above = ancestorIds(tree, resource.id)
    const on = (list, ids = [resource.id]) => list.find((row) => ids.includes(row.resourceId))
    const seated = on(open)
    const seatedAbove = on(open, above)
    const dirty = on(clearing)
    const blocked = blocks.find((row) => [resource.id, ...above].includes(row.resourceId) && overlaps(row.startAt, row.endAt, now, new Date(+now + 1)))
    const due = reservations.filter((row) => +row.startAt <= +soon)
    const reserved = on(due) ?? on(due, above)
    const next = on(reservations) ?? on(reservations, above)
    let state = { state: 'FREE' }
    if (seated) state = { state: 'BUSY', sessionId: seated.holderId, overdue: +seated.endAt <= +now }
    else if (seatedAbove) state = { state: 'HELD', sessionId: seatedAbove.holderId, byResourceId: seatedAbove.resourceId }
    else if (blocked) state = { state: 'OUT_OF_USE', byResourceId: blocked.resourceId }
    else if (dirty) state = { state: 'CLEARING', sessionId: dirty.holderId }
    else if (reserved) state = { state: 'RESERVED', reservationId: reserved.holderId, byResourceId: reserved.resourceId }
    if (next && next.holderId !== state.reservationId) state.nextReservationId = next.holderId
    states[resource.id] = state
  }
  return states
}

/** Who is on duty at `now`: a resource's own staff, else the nearest ancestor's. */
export function effectiveStaff({ resources, assignments, now }) {
  const tree = new Map(resources.map((row) => [row.id, row]))
  const current = assignments.filter((row) => +row.startAt <= +now && +now < +row.endAt)
  const staff = {}
  for (const resource of resources) {
    if (isPool(resource)) continue
    for (const id of [resource.id, ...ancestorIds(tree, resource.id)]) {
      const names = current.filter((row) => row.resourceId === id).map((row) => row.displayName)
      if (names.length) { staff[resource.id] = { names, fromResourceId: id }; break }
    }
  }
  return staff
}
