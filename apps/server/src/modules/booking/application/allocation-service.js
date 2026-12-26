// @req FR-309 — the only writer of ResourceAllocation. A node's allocation
//   blocks its ancestors and descendants, siblings stay free, a pool offers its
//   quantity less blocked and allocated units, and a holder's items succeed or
//   fail together. Every function takes a transaction so a caller (restaurant
//   seating, the queue) composes it with its own writes; open that transaction
//   with inBookingTransaction. No viewer check here: callers pass a scope they
//   have already authorized with assertModuleAccess.
// @spec ADR-130 section 4 (lock: every requested resource and ancestor gets an
//   unconditional version increment, roots first then id)
// @tested tests/integration/fr309-bookable-resources.test.js
import { ALLOCATION_HOLDER_TYPES, OPEN_RESERVATION_STATUSES } from '@/lib/validation/enums'
import {
  ancestorIds, descendantIds, isPool, lockOrder, overlaps, peakQuantity, tablesUnder,
} from '../domain/availability'

export function bookingError(status, message, details) {
  return Object.assign(new Error(message), { status, ...(details ? { details } : {}) })
}

const TREE_CHANGED = 'BOOKING_TREE_CHANGED'
const RETRYABLE = (error) => error?.message === TREE_CHANGED || error?.code === 'P2034'

/** One booking transaction, retried when the tree moved or the database asked. */
export async function inBookingTransaction(db, work, { attempts = 3 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.$transaction(work, { maxWait: 10_000, timeout: 30_000 })
    } catch (error) {
      if (attempt >= attempts || !RETRYABLE(error)) throw error
    }
  }
}

async function loadTree(tx, scope) {
  const rows = await tx.bookableResource.findMany({ where: { businessId: scope.businessId, branchId: scope.branchId } })
  return new Map(rows.map((row) => [row.id, row]))
}

/**
 * Write-lock `resourceIds` and all their ancestors until the transaction ends,
 * then return the Branch's tree as it stands under the lock. The increment is
 * unconditional on purpose: a stale-version check would refuse sibling bookings.
 */
export async function lockResources(tx, scope, resourceIds) {
  // Take SQLite's single write lock before the first read; a no-op on PostgreSQL.
  await tx.$executeRaw`UPDATE "BookableResource" SET "version" = "version" WHERE 1 = 0`
  const before = await loadTree(tx, scope)
  if (resourceIds.some((id) => !before.has(id))) throw bookingError(422, 'RESOURCE_NOT_FOUND')
  const chain = (tree) => lockOrder(tree, resourceIds.flatMap((id) => [id, ...ancestorIds(tree, id)]))
  const order = chain(before)
  for (const id of order) await tx.bookableResource.update({ where: { id }, data: { version: { increment: 1 } } })
  const tree = await loadTree(tx, scope)
  if (chain(tree).join() !== order.join()) throw bookingError(409, TREE_CHANGED)
  return tree
}

export const activeAllocations = (tx, resourceIds, from) =>
  tx.resourceAllocation.findMany({ where: { resourceId: { in: resourceIds }, releasedAt: null, endAt: { gt: from } } })

export const liveBlocks = (tx, resourceIds, from) =>
  tx.resourceBlock.findMany({ where: { resourceId: { in: resourceIds }, OR: [{ endAt: null }, { endAt: { gt: from } }] } })

const sameHolder = (a, b) => a.holderType === b.holderType && a.holderId === b.holderId

export function assertInterval(startAt, endAt) {
  if (!(startAt instanceof Date) || !(endAt instanceof Date) || !(+endAt > +startAt)) throw bookingError(422, 'INTERVAL_INVALID')
}

function assertHolder({ holderType, holderId }) {
  if (!ALLOCATION_HOLDER_TYPES.includes(holderType) || !holderId) throw bookingError(422, 'HOLDER_INVALID')
}

/**
 * Allocate `items` (`{ resourceId, quantity }`) to one holder over [startAt, endAt).
 * @returns `{ allocations, seats, warnings }` — warnings never refuse the booking.
 */
export async function allocate(tx, { scope, holderType, holderId, items, startAt, endAt }) {
  assertHolder({ holderType, holderId })
  assertInterval(startAt, endAt)
  const wanted = (items ?? []).map((item) => ({ resourceId: item.resourceId, quantity: item.quantity ?? 1 }))
  const ids = wanted.map((item) => item.resourceId)
  if (!wanted.length || new Set(ids).size !== ids.length) throw bookingError(422, 'ALLOCATION_ITEMS_INVALID')
  if (wanted.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) throw bookingError(422, 'ALLOCATION_ITEMS_INVALID')

  const holder = { holderType, holderId }
  const tree = await lockResources(tx, scope, ids)
  const held = await tx.resourceAllocation.findMany({ where: { ...holder, releasedAt: null } })
  const heldNodes = [...held.map((row) => row.resourceId), ...ids].filter((id) => tree.has(id) && !isPool(tree.get(id)))
  const warnings = []

  for (const item of wanted) {
    const resource = tree.get(item.resourceId)
    if (resource.status !== 'ACTIVE') throw bookingError(422, 'RESOURCE_ARCHIVED', { resourceId: resource.id })
    if (isPool(resource)) {
      const claims = [
        ...await activeAllocations(tx, [resource.id], startAt),
        ...await liveBlocks(tx, [resource.id], startAt),
      ]
      const available = resource.quantity - peakQuantity(claims, startAt, endAt)
      if (item.quantity > available) throw bookingError(409, 'POOL_UNAVAILABLE', { resourceId: resource.id, available: Math.max(0, available) })
      continue
    }
    if (item.quantity !== 1) throw bookingError(422, 'UNIQUE_RESOURCE_QUANTITY', { resourceId: resource.id })
    const above = ancestorIds(tree, resource.id)
    const below = descendantIds(tree, resource.id)
    if (heldNodes.some((id) => above.includes(id) || below.includes(id))) throw bookingError(422, 'HOLDER_NODE_AND_DESCENDANT')
    const taken = (await activeAllocations(tx, [resource.id, ...above, ...below], startAt))
      .filter((row) => overlaps(row.startAt, row.endAt, startAt, endAt))
    if (taken.length) throw bookingError(409, 'RESOURCE_UNAVAILABLE', { resourceId: resource.id, heldResourceId: taken[0].resourceId })
    const blocks = (await liveBlocks(tx, [resource.id, ...above, ...below], startAt))
      .filter((row) => overlaps(row.startAt, row.endAt, startAt, endAt))
    if (blocks.some((row) => row.resourceId === resource.id || above.includes(row.resourceId))) {
      throw bookingError(409, 'RESOURCE_BLOCKED', { resourceId: resource.id })
    }
    for (const row of blocks) warnings.push({ code: 'DESCENDANT_BLOCKED', resourceId: row.resourceId })
  }

  const blocked = new Set(warnings.map((warning) => warning.resourceId))
  const tables = [...new Set(heldNodes)].flatMap((id) => tablesUnder(tree, id))
    .filter((table) => ![table.id, ...ancestorIds(tree, table.id)].some((id) => blocked.has(id)))
  const extraSeats = [...held, ...wanted]
    .filter((row) => tree.get(row.resourceId)?.kind === 'EXTRA_SEAT')
    .reduce((sum, row) => sum + row.quantity, 0)
  const seatLimit = tables.reduce((sum, table) => sum + table.maxExtraSeats, 0)
  if (extraSeats > seatLimit) throw bookingError(409, 'EXTRA_SEATS_OVER_TABLE_LIMIT', { limit: seatLimit })

  const allocations = []
  for (const item of wanted) {
    allocations.push(await tx.resourceAllocation.create({
      data: { ...scopeData(scope), ...holder, resourceId: item.resourceId, quantity: item.quantity, startAt, endAt },
    }))
  }
  const seats = tables.reduce((sum, table) => sum + table.seatsPerUnit, 0) + extraSeats
  return { allocations, seats, warnings }
}

export const scopeData = (scope) => ({ tenantId: scope.tenantId, businessId: scope.businessId, branchId: scope.branchId })

const holderWhere = (scope, { holderType, holderId }) => ({ businessId: scope.businessId, holderType, holderId, releasedAt: null })

/** Free everything a holder has, now. */
export async function releaseHolder(tx, { scope, holderType, holderId, now = new Date() }) {
  assertHolder({ holderType, holderId })
  const released = await tx.resourceAllocation.updateMany({
    where: holderWhere(scope, { holderType, holderId }),
    data: { releasedAt: now, version: { increment: 1 } },
  })
  return { released: released.count }
}

/** Seating: the same allocation rows change holder, so nothing is counted twice. */
export async function transferHolder(tx, { scope, from, to }) {
  assertHolder(from)
  assertHolder(to)
  const moved = await tx.resourceAllocation.updateMany({
    where: holderWhere(scope, from),
    data: { holderType: to.holderType, holderId: to.holderId, version: { increment: 1 } },
  })
  if (!moved.count) throw bookingError(409, 'HOLDER_HAS_NO_ALLOCATION')
  return { moved: moved.count }
}

/** Mark open reservations for staff attention. Never cancels one. */
export async function flagReservations(tx, allocations, reason, now = new Date()) {
  const ids = [...new Set(allocations.filter((row) => row.holderType === 'RESERVATION').map((row) => row.holderId))]
  if (!ids.length) return []
  const rows = await tx.reservation.findMany({ where: { id: { in: ids }, status: { in: OPEN_RESERVATION_STATUSES } }, select: { id: true } })
  const flagged = rows.map((row) => row.id)
  await tx.reservation.updateMany({ where: { id: { in: flagged } }, data: { flaggedAt: now, flagReason: reason } })
  return flagged
}

/**
 * Move a holder's end time (a party staying longer, or leaving earlier). It is
 * never refused for a clash: the party is already there, so the affected later
 * reservations are flagged and returned.
 */
export async function extendHolder(tx, { scope, holderType, holderId, endAt, now = new Date() }) {
  assertHolder({ holderType, holderId })
  const where = holderWhere(scope, { holderType, holderId })
  const first = await tx.resourceAllocation.findMany({ where })
  if (!first.length) throw bookingError(409, 'HOLDER_HAS_NO_ALLOCATION')
  for (const row of first) assertInterval(row.startAt, endAt)
  const tree = await lockResources(tx, scope, first.map((row) => row.resourceId))
  await tx.resourceAllocation.updateMany({ where, data: { endAt, version: { increment: 1 } } })

  const clashes = []
  for (const row of first) {
    const resource = tree.get(row.resourceId)
    if (isPool(resource)) {
      const claims = [...await activeAllocations(tx, [resource.id], row.startAt), ...await liveBlocks(tx, [resource.id], row.startAt)]
      if (peakQuantity(claims, row.startAt, endAt) <= resource.quantity) continue
    }
    const family = [resource.id, ...ancestorIds(tree, resource.id), ...descendantIds(tree, resource.id)]
    clashes.push(...(await activeAllocations(tx, family, row.startAt))
      .filter((other) => !sameHolder(other, { holderType, holderId }) && overlaps(other.startAt, other.endAt, row.startAt, endAt)))
  }
  return { affectedReservationIds: await flagReservations(tx, clashes, 'OVERSTAY', now) }
}
