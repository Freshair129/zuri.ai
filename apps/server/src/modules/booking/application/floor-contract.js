// @req FR-311, FR-314 — the booking side of the floor plan and of seating: which
//   resources are in use, registering the resources a published plan names, and
//   marking a reservation or queue ticket seated. Booking stays the only writer
//   of its records; restaurant composes these with its own writes.
// @spec ADR-130, ADR-131 (publish needs a "current or future allocations" read)
// @tested tests/integration/fr311-floor-and-seating.test.js
//
// No viewer check here: callers pass a scope they have already authorized with
// assertModuleAccess, and writers take the caller's transaction.
import { NEW_RESERVATION_STATUSES, QUEUE_TICKET_STATUSES } from '@/lib/validation/enums'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { activeAllocations, bookingError, liveBlocks, scopeData } from './allocation-service'

// The first two statuses of a ticket are the ones still waiting for a table.
const UNSEATED = QUEUE_TICKET_STATUSES.slice(0, 2)
const branchWhere = (scope) => ({ businessId: scope.businessId, branchId: scope.branchId })

export const listBranchResources = (db, scope) =>
  db.bookableResource.findMany({ where: branchWhere(scope), orderBy: [{ kind: 'asc' }, { code: 'asc' }] })

/** Allocations not yet released that end after `from`, and blocks still in force. */
export async function listLiveClaims(db, scope, from) {
  const ids = (await listBranchResources(db, scope)).map((row) => row.id)
  return { allocations: await activeAllocations(db, ids, from), blocks: await liveBlocks(db, ids, from) }
}

/** Every allocation a holder has had, released ones included. */
export const listHolderAllocations = (db, scope, holderType, holderIds) =>
  holderIds.length
    ? db.resourceAllocation.findMany({ where: { ...branchWhere(scope), holderType, holderId: { in: holderIds } } })
    : Promise.resolve([])

/** Reservations still to arrive that overlap [from, to) and queue tickets of one service day. */
export async function listSeatable(db, scope, { from, to, serviceDay }) {
  const reservations = await db.reservation.findMany({
    where: { ...branchWhere(scope), status: { in: NEW_RESERVATION_STATUSES }, startAt: { lt: to }, endAt: { gt: from } },
    orderBy: { startAt: 'asc' },
    select: { id: true, code: true, contactName: true, partySize: true, startAt: true, endAt: true, status: true },
  })
  const queue = await db.queueTicket.findMany({
    where: { ...branchWhere(scope), serviceDay, status: { in: UNSEATED } },
    orderBy: { number: 'asc' },
    select: { id: true, number: true, callingName: true, partySize: true, status: true },
  })
  return { reservations, queue }
}

/**
 * Create or bring up to date one unique resource inside the caller's
 * transaction. `fields` is `{ kind, code, name, parentResourceId, seatsPerUnit,
 * maxExtraSeats, status }`; the caller has validated the tree shape.
 */
export async function writeResource(tx, { scope, id, fields, actorId }) {
  const row = id
    ? await tx.bookableResource.update({ where: { id }, data: fields })
    : await tx.bookableResource.create({ data: { ...scopeData(scope), quantity: 1, ...fields } })
  await recordAudit(tx, {
    entityType: 'BOOKABLE_RESOURCE', entityId: row.id, action: id ? 'UPDATED' : 'CREATED', payload: fields,
    actorId, tenantId: scope.tenantId, businessId: scope.businessId,
  })
  return row
}

async function auditStatus(tx, scope, entityType, entityId, from, to, actorId) {
  await recordAudit(tx, {
    entityType, entityId, action: 'STATUS_CHANGED', payload: { from, to },
    actorId, tenantId: scope.tenantId, businessId: scope.businessId,
  })
}

/** CONFIRMED or PENDING → SEATED. The caller moves the allocations. */
export async function markReservationSeated(tx, { scope, reservationId, now, actorId }) {
  const current = await tx.reservation.findFirst({ where: { id: reservationId, ...branchWhere(scope) } })
  if (!current) throw bookingError(404, 'Reservation not found')
  if (!NEW_RESERVATION_STATUSES.includes(current.status)) throw bookingError(409, 'RESERVATION_TRANSITION_REFUSED')
  if (now >= current.endAt) throw bookingError(409, 'RESERVATION_ENDED')
  const written = await tx.reservation.updateMany({
    where: { id: current.id, version: current.version },
    data: { status: 'SEATED', version: { increment: 1 } },
  })
  if (written.count !== 1) throw bookingError(409, 'RESERVATION_CHANGED')
  await auditStatus(tx, scope, 'RESERVATION', current.id, current.status, 'SEATED', actorId)
  return current
}

/** SEATED → COMPLETED when the table session closes. */
export async function completeSeatedReservation(tx, { scope, reservationId, actorId }) {
  const written = await tx.reservation.updateMany({
    where: { id: reservationId, ...branchWhere(scope), status: 'SEATED' },
    data: { status: 'COMPLETED', version: { increment: 1 } },
  })
  if (written.count) await auditStatus(tx, scope, 'RESERVATION', reservationId, 'SEATED', 'COMPLETED', actorId)
}

/** WAITING or CALLED → SEATED. */
export async function markQueueTicketSeated(tx, { scope, queueTicketId, now, actorId }) {
  const current = await tx.queueTicket.findFirst({ where: { id: queueTicketId, ...branchWhere(scope) } })
  if (!current) throw bookingError(404, 'Queue ticket not found')
  const written = await tx.queueTicket.updateMany({
    where: { id: current.id, status: { in: UNSEATED } },
    data: { status: 'SEATED', seatedAt: now, version: { increment: 1 } },
  })
  if (written.count !== 1) throw bookingError(409, 'QUEUE_TICKET_NOT_WAITING')
  await auditStatus(tx, scope, 'QUEUE_TICKET', current.id, current.status, 'SEATED', actorId)
  return current
}
