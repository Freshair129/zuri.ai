// @req FR-309 — staff-entered reservations and computed availability. One
//   reservation holds many allocations that succeed or fail together; service
//   hours limit when it may be entered. It stores no order and no money.
// @spec ADR-130; BR-001; SEC-001
// @tested tests/integration/fr309-bookable-resources.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { retryOnCodeConflict } from '@/lib/ids'
import {
  NEW_RESERVATION_STATUSES, RELEASING_RESERVATION_STATUSES, RESERVATION_SOURCES, RESERVATION_STATUSES, RESERVATION_TRANSITIONS,
} from '@/lib/validation/enums'
import { BOOKING_READ_PERMISSION, BOOKING_RESERVATION_WRITE_PERMISSION } from '@/modules/identity/rbac'
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { recordAudit } from '@/modules/project-manager/application/audit'
import {
  ancestorIds, descendantIds, isPool, localDayMinute, overlaps, peakQuantity, tablesUnder, withinServiceHours,
} from '../domain/availability'
import {
  activeAllocations, allocate, assertInterval, bookingError, inBookingTransaction, liveBlocks, releaseHolder, scopeData,
} from './allocation-service'

const HOLDER = 'RESERVATION'
const actor = (viewer) => viewer?.principal?.id ?? null
const instant = z.string().datetime({ offset: true }).transform((value) => new Date(value))
const items = z.array(z.object({ resourceId: z.string().min(1), quantity: z.number().int().min(1).default(1) }).strict()).min(1).max(50)

const fields = {
  contactName: z.string().trim().min(1).max(120),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  partySize: z.number().int().min(1).max(10000),
  note: z.string().trim().max(1000).nullable().optional(),
}

const zCreate = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  ...fields,
  startAt: instant,
  endAt: instant,
  status: z.enum(NEW_RESERVATION_STATUSES).default('CONFIRMED'),
  source: z.enum(RESERVATION_SOURCES).default('STAFF'),
  customerId: z.string().min(1).nullable().optional(),
  items,
}).strict()

const zUpdate = z.object({
  version: z.number().int().positive(),
  contactName: fields.contactName.optional(),
  contactPhone: fields.contactPhone,
  partySize: fields.partySize.optional(),
  note: fields.note,
  startAt: instant.optional(),
  endAt: instant.optional(),
  items: items.optional(),
}).strict()

const zStatus = z.object({ version: z.number().int().positive(), status: z.enum(RESERVATION_STATUSES) }).strict()

const access = (db, viewer, businessId, permission = BOOKING_RESERVATION_WRITE_PERMISSION) =>
  assertModuleAccess(db, viewer, businessId, { module: 'reservations', permission })

async function assertServiceHours(tx, scope, startAt, endAt) {
  assertInterval(startAt, endAt)
  const rows = await tx.serviceHours.findMany({ where: { businessId: scope.businessId, branchId: scope.branchId } })
  if (!withinServiceHours(rows, startAt, endAt)) throw bookingError(422, 'OUTSIDE_SERVICE_HOURS')
}

async function nextCode(tx, businessId, startAt) {
  const prefix = `RSV-${localDayMinute(startAt).serviceDay.replace(/-/g, '')}-`
  const used = await tx.reservation.count({ where: { businessId, code: { startsWith: prefix } } })
  return `${prefix}${String(used + 1).padStart(3, '0')}`
}

async function reservationDto(db, reservation, extra = {}) {
  const allocations = await db.resourceAllocation.findMany({
    where: { holderType: HOLDER, holderId: reservation.id, releasedAt: null },
    select: { id: true, resourceId: true, quantity: true, startAt: true, endAt: true },
  })
  return { ...reservation, allocations, ...extra }
}

function seatWarnings(result, partySize) {
  return [...result.warnings, ...(result.seats < partySize ? [{ code: 'SEATS_BELOW_PARTY', seats: result.seats }] : [])]
}

function audit(tx, viewer, row, action, payload) {
  return recordAudit(tx, {
    entityType: 'RESERVATION', entityId: row.id, action, payload, actorId: actor(viewer), tenantId: row.tenantId, businessId: row.businessId,
  })
}

export async function createReservation(input, { db = prisma, viewer } = {}) {
  const data = zCreate.parse(input)
  const business = await access(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  if (data.customerId) {
    const customer = await db.customer.findUnique({ where: { id: data.customerId }, select: { tenantId: true, businessId: true, deletedAt: true } })
    if (!customer || customer.deletedAt || customer.tenantId !== business.tenantId || (customer.businessId && customer.businessId !== business.id)) {
      throw bookingError(422, 'CUSTOMER_NOT_FOUND')
    }
  }
  const { items: wanted, businessId, branchId, ...record } = data
  return retryOnCodeConflict(() => inBookingTransaction(db, async (tx) => {
    await assertServiceHours(tx, scope, data.startAt, data.endAt)
    const id = crypto.randomUUID()
    // Allocate first: it takes the resource locks that serialize the code count.
    const result = await allocate(tx, {
      scope, holderType: HOLDER, holderId: id, items: wanted, startAt: data.startAt, endAt: data.endAt,
    })
    const created = await tx.reservation.create({
      data: { id, ...scopeData(scope), ...record, code: await nextCode(tx, business.id, data.startAt), createdByPersonId: actor(viewer) },
    })
    await audit(tx, viewer, created, 'CREATED', { code: created.code, items: wanted })
    return reservationDto(tx, created, { seats: result.seats, warnings: seatWarnings(result, data.partySize) })
  }), { attempts: 10 })
}

async function loadReservation(db, viewer, reservationId, permission) {
  const reservation = await db.reservation.findUnique({ where: { id: String(reservationId) } })
  if (!reservation) throw bookingError(404, 'Reservation not found')
  await access(db, viewer, reservation.businessId, permission)
  return reservation
}

async function claimVersion(tx, reservation, version, data) {
  const written = await tx.reservation.updateMany({
    where: { id: reservation.id, version },
    data: { ...data, version: { increment: 1 } },
  })
  if (written.count !== 1) throw bookingError(409, 'RESERVATION_CHANGED')
  return tx.reservation.findUnique({ where: { id: reservation.id } })
}

/** Change details, times or resources before seating; all of it or none of it. */
export async function updateReservation(reservationId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version, items: wanted, ...patch } = zUpdate.parse(input)
  const found = await loadReservation(db, viewer, reservationId)
  return inBookingTransaction(db, async (tx) => {
    const current = await tx.reservation.findUnique({ where: { id: found.id } })
    if (!NEW_RESERVATION_STATUSES.includes(current.status)) throw bookingError(409, 'RESERVATION_NOT_EDITABLE')
    const reallocate = Boolean(wanted || patch.startAt || patch.endAt)
    const updated = await claimVersion(tx, current, version, { ...patch, ...(reallocate ? { flaggedAt: null, flagReason: null } : {}) })
    let extra = {}
    if (reallocate) {
      const held = await tx.resourceAllocation.findMany({ where: { holderType: HOLDER, holderId: current.id, releasedAt: null } })
      await assertServiceHours(tx, current, updated.startAt, updated.endAt)
      await releaseHolder(tx, { scope: current, holderType: HOLDER, holderId: current.id, now })
      const result = await allocate(tx, {
        scope: current, holderType: HOLDER, holderId: current.id, startAt: updated.startAt, endAt: updated.endAt,
        items: wanted ?? held.map(({ resourceId, quantity }) => ({ resourceId, quantity })),
      })
      extra = { seats: result.seats, warnings: seatWarnings(result, updated.partySize) }
    }
    await audit(tx, viewer, updated, 'UPDATED', { ...patch, ...(wanted ? { items: wanted } : {}) })
    return reservationDto(tx, updated, extra)
  })
}

export async function setReservationStatus(reservationId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version, status } = zStatus.parse(input)
  const found = await loadReservation(db, viewer, reservationId)
  return inBookingTransaction(db, async (tx) => {
    const current = await tx.reservation.findUnique({ where: { id: found.id } })
    if (current.version !== version) throw bookingError(409, 'RESERVATION_CHANGED')
    if (!RESERVATION_TRANSITIONS[current.status].includes(status)) throw bookingError(409, 'RESERVATION_TRANSITION_REFUSED')
    if (status === 'NO_SHOW' && now < current.startAt) throw bookingError(409, 'RESERVATION_NOT_DUE')
    if (status === 'SEATED' && now >= current.endAt) throw bookingError(409, 'RESERVATION_ENDED')
    const updated = await claimVersion(tx, current, version, { status })
    if (RELEASING_RESERVATION_STATUSES.includes(status)) await releaseHolder(tx, { scope: current, holderType: HOLDER, holderId: current.id, now })
    await audit(tx, viewer, updated, 'STATUS_CHANGED', { from: current.status, to: status })
    return reservationDto(tx, updated)
  })
}

export async function getReservation(reservationId, { db = prisma, viewer } = {}) {
  return reservationDto(db, await loadReservation(db, viewer, reservationId, BOOKING_READ_PERMISSION))
}

/** Reservations whose interval meets [from, to). */
export async function listReservations({ businessId, branchId, from, to }, { db = prisma, viewer } = {}) {
  const business = await access(db, viewer, businessId, BOOKING_READ_PERMISSION)
  const scope = await loadBranch(db, business, branchId)
  const range = { from: instant.parse(from), to: instant.parse(to) }
  const rows = await db.reservation.findMany({
    where: { ...scope, startAt: { lt: range.to }, endAt: { gt: range.from } },
    orderBy: { startAt: 'asc' },
  })
  return Promise.all(rows.map((row) => reservationDto(db, row)))
}

/**
 * What is free over [startAt, endAt), computed on every call. For each resource:
 * `available` units, `offeredSeats`, and why it is not free (`HELD`,
 * `HELD_ANCESTOR`, `HELD_DESCENDANT`, `BLOCKED`, `ARCHIVED`).
 */
export async function getAvailability({ businessId, branchId, startAt, endAt }, { db = prisma, viewer } = {}) {
  const business = await assertModuleAccess(db, viewer, businessId, {
    module: ['reservations', 'walkInQueue', 'tableService'], permission: BOOKING_READ_PERMISSION,
  })
  const scope = await loadBranch(db, business, branchId)
  const start = instant.parse(startAt)
  const end = instant.parse(endAt)
  assertInterval(start, end)
  const rows = await db.bookableResource.findMany({ where: scope, orderBy: [{ kind: 'asc' }, { code: 'asc' }] })
  const tree = new Map(rows.map((row) => [row.id, row]))
  const ids = rows.map((row) => row.id)
  const inRange = (row) => overlaps(row.startAt, row.endAt, start, end)
  const allocations = (await activeAllocations(db, ids, start)).filter(inRange)
  const blocks = (await liveBlocks(db, ids, start)).filter(inRange)
  const on = (list, wanted) => list.some((row) => wanted.includes(row.resourceId))
  const resources = rows.map((resource) => {
    const own = [resource.id]
    const above = ancestorIds(tree, resource.id)
    let reason = resource.status === 'ARCHIVED' ? 'ARCHIVED' : null
    let available
    if (isPool(resource)) {
      const claims = [...allocations, ...blocks].filter((row) => row.resourceId === resource.id)
      available = reason ? 0 : Math.max(0, resource.quantity - peakQuantity(claims, start, end))
    } else {
      reason ??= on(blocks, [...own, ...above]) ? 'BLOCKED'
        : on(allocations, own) ? 'HELD'
          : on(allocations, above) ? 'HELD_ANCESTOR'
            : on(allocations, descendantIds(tree, resource.id)) ? 'HELD_DESCENDANT' : null
      available = reason ? 0 : 1
    }
    const offeredSeats = isPool(resource) ? 0 : tablesUnder(tree, resource.id)
      .filter((table) => !on(blocks, [table.id, ...ancestorIds(tree, table.id)]))
      .reduce((sum, table) => sum + table.seatsPerUnit, 0)
    return { ...resource, available, offeredSeats, reason }
  })
  return { startAt: start, endAt: end, resources }
}
