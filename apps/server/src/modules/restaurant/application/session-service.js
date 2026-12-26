// @req FR-311 — seat a walk-in party, a queue ticket or a reservation on one or
//   more resources; move, extend, close and clear the table session. Every
//   allocation goes through booking's allocate/transferHolder/extendHolder/
//   releaseHolder contracts, so nothing is counted twice.
// @spec ADR-130 sections 3 and 4
// @tested tests/integration/fr311-floor-and-seating.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { retryOnCodeConflict } from '@/lib/ids'
import { RESTAURANT_SESSION_WRITE_PERMISSION } from '@/modules/identity/rbac'
import { recordAudit } from '@/modules/project-manager/application/audit'
import {
  allocate, extendHolder, inBookingTransaction, releaseHolder, transferHolder,
} from '@/modules/booking/application/allocation-service'
import {
  completeSeatedReservation, listBranchResources, listHolderAllocations, listLiveClaims,
  markReservationSeated,
} from '@/modules/booking/application/floor-contract'
import { setQueueTicketStatus } from '@/modules/booking/application/queue-service'
import { ancestorIds, descendantIds, isPool, localDayMinute } from '@/modules/booking/domain/availability'
import { actorOf, failure, floorScope } from './shared'

const HOLDER = 'TABLE_SESSION'
export const DEFAULT_SITTING_MINUTES = 90
const MINIMUM_SITTING_MINUTES = 30

const items = z.array(z.object({ resourceId: z.string().min(1), quantity: z.number().int().min(1).max(1000).default(1) }).strict()).min(1).max(50)
const minutes = z.number().int().min(5).max(720)

const zOpen = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  items: items.optional(),
  partySize: z.number().int().min(1).max(10000).optional(),
  partyName: z.string().trim().max(120).nullable().optional(),
  minutes: minutes.optional(),
  reservationId: z.string().min(1).optional(),
  queueTicketId: z.string().min(1).optional(),
}).strict().refine((value) => !(value.reservationId && value.queueTicketId), 'one of reservationId or queueTicketId')

const zUpdate = z.discriminatedUnion('action', [
  z.object({ version: z.number().int().positive(), action: z.literal('extend'), minutes: minutes.default(30) }).strict(),
  z.object({ version: z.number().int().positive(), action: z.literal('move'), items }).strict(),
  z.object({ version: z.number().int().positive(), action: z.literal('close') }).strict(),
  z.object({ version: z.number().int().positive(), action: z.literal('clear') }).strict(),
])

const addMinutes = (date, count) => new Date(+date + count * 60000)

const audit = (tx, viewer, session, action, payload) => recordAudit(tx, {
  entityType: 'TABLE_SESSION', entityId: session.id, action, payload,
  actorId: actorOf(viewer), tenantId: session.tenantId, businessId: session.businessId,
})

/** The requested nodes with their ancestors and descendants. */
function familyOf(tree, wanted) {
  return new Set(wanted.filter(({ resourceId }) => tree.has(resourceId) && !isPool(tree.get(resourceId)))
    .flatMap(({ resourceId }) => [resourceId, ...ancestorIds(tree, resourceId), ...descendantIds(tree, resourceId)]))
}

/**
 * Refuse a table that another party still sits at, even past its expected end,
 * and finish a waiting-to-be-cleared session on any table being used again.
 */
async function assertUnoccupied(tx, scope, wanted, sessionId, now) {
  const resources = await listBranchResources(tx, scope)
  const family = familyOf(new Map(resources.map((row) => [row.id, row])), wanted)
  const live = await tx.tableSession.findMany({
    where: { businessId: scope.businessId, branchId: scope.branchId, status: { in: ['OPEN', 'CLEARING'] }, id: { not: sessionId } },
  })
  const rows = await listHolderAllocations(tx, scope, HOLDER, live.map((row) => row.id))
  for (const session of live) {
    const own = rows.filter((row) => row.holderId === session.id && family.has(row.resourceId))
    if (session.status === 'OPEN' && own.some((row) => !row.releasedAt)) throw failure(409, 'TABLE_OCCUPIED')
    if (session.status === 'CLEARING' && own.some((row) => +row.releasedAt === +session.closedAt)) {
      await tx.tableSession.update({ where: { id: session.id }, data: { status: 'CLOSED', version: { increment: 1 } } })
    }
  }
}

/** The sitting ends at the next booking of these tables when that leaves at least half an hour. */
async function walkInEnd(tx, scope, wanted, requested, now) {
  if (requested) return addMinutes(now, requested)
  const resources = await listBranchResources(tx, scope)
  const family = familyOf(new Map(resources.map((row) => [row.id, row])), wanted)
  const { allocations } = await listLiveClaims(tx, scope, now)
  const next = allocations
    .filter((row) => family.has(row.resourceId) && row.startAt >= addMinutes(now, MINIMUM_SITTING_MINUTES))
    .reduce((first, row) => (!first || row.startAt < first ? row.startAt : first), null)
  const usual = addMinutes(now, DEFAULT_SITTING_MINUTES)
  return next && next < usual ? next : usual
}

async function nextCode(tx, businessId, now) {
  const prefix = `TS-${localDayMinute(now).serviceDay.replace(/-/g, '')}-`
  const used = await tx.tableSession.count({ where: { businessId, code: { startsWith: prefix } } })
  return `${prefix}${String(used + 1).padStart(3, '0')}`
}

const sessionDto = async (db, scope, session, extra = {}) => ({
  ...session,
  allocations: (await listHolderAllocations(db, scope, HOLDER, [session.id])).filter((row) => !row.releasedAt),
  ...extra,
})

export async function openSession(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zOpen.parse(input)
  const scope = await floorScope(db, viewer, data, RESTAURANT_SESSION_WRITE_PERMISSION)
  if (!data.reservationId && !data.items) throw failure(422, 'ALLOCATION_ITEMS_INVALID')
  if (!data.reservationId && !data.queueTicketId && !data.partySize) throw failure(422, 'PARTY_SIZE_REQUIRED')
  const actorId = actorOf(viewer)

  return retryOnCodeConflict(() => inBookingTransaction(db, async (tx) => {
    const id = crypto.randomUUID()
    let party = { partySize: data.partySize, partyName: data.partyName ?? null }
    let wanted = data.items
    let expectedEndAt
    let warnings = []

    if (data.reservationId) {
      const reservation = await markReservationSeated(tx, { scope, reservationId: data.reservationId, now, actorId })
      const held = await listHolderAllocations(tx, scope, 'RESERVATION', [reservation.id])
      const current = held.filter((row) => !row.releasedAt)
      const reserved = current.map(({ resourceId, quantity }) => ({ resourceId, quantity }))
      wanted = data.items ?? reserved
      party = { partySize: data.partySize ?? reservation.partySize, partyName: data.partyName ?? reservation.contactName }
      expectedEndAt = data.minutes ? addMinutes(now, data.minutes) : new Date(Math.max(+reservation.endAt, +addMinutes(now, MINIMUM_SITTING_MINUTES)))
      await assertUnoccupied(tx, scope, wanted, id, now)
      const same = (list) => list.map((row) => `${row.resourceId}:${row.quantity}`).sort().join()
      const onTime = current.every((row) => row.startAt <= now && +row.endAt === +expectedEndAt)
      if (onTime && same(wanted) === same(reserved)) {
        await transferHolder(tx, { scope, from: { holderType: 'RESERVATION', holderId: reservation.id }, to: { holderType: HOLDER, holderId: id } })
      } else {
        // Early, late or on other tables: the old claim ends and the new one
        // starts in the same transaction, so the party is never counted twice.
        await releaseHolder(tx, { scope, holderType: 'RESERVATION', holderId: reservation.id, now })
        warnings = (await allocate(tx, { scope, holderType: HOLDER, holderId: id, items: wanted, startAt: now, endAt: expectedEndAt })).warnings
      }
    } else {
      if (data.queueTicketId) {
        const found = await tx.queueTicket.findFirst({ where: { id: data.queueTicketId, businessId: scope.businessId, branchId: scope.branchId } })
        if (!found) throw failure(404, 'Queue ticket not found')
        // Booking owns the ticket; its service joins this transaction.
        const ticket = await setQueueTicketStatus(found.id, { version: found.version, status: 'SEATED' }, { db: tx, viewer, now })
        party = { partySize: data.partySize ?? ticket.partySize, partyName: data.partyName ?? ticket.callingName }
      }
      await assertUnoccupied(tx, scope, wanted, id, now)
      expectedEndAt = await walkInEnd(tx, scope, wanted, data.minutes, now)
      const result = await allocate(tx, { scope, holderType: HOLDER, holderId: id, items: wanted, startAt: now, endAt: expectedEndAt })
      warnings = [...result.warnings, ...(result.seats < party.partySize ? [{ code: 'SEATS_BELOW_PARTY', seats: result.seats }] : [])]
    }

    const session = await tx.tableSession.create({
      data: {
        id, ...scope, code: await nextCode(tx, scope.businessId, now), ...party, openedAt: now, expectedEndAt,
        reservationId: data.reservationId ?? null, queueTicketId: data.queueTicketId ?? null, openedByPersonId: actorId,
      },
    })
    await audit(tx, viewer, session, 'OPENED', { code: session.code, items: wanted })
    return sessionDto(tx, scope, session, { warnings })
  }), { attempts: 10 })
}

export async function updateSession(sessionId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zUpdate.parse(input)
  const found = await db.tableSession.findUnique({ where: { id: String(sessionId) } })
  if (!found) throw failure(404, 'Table session not found')
  const scope = await floorScope(db, viewer, found, RESTAURANT_SESSION_WRITE_PERMISSION)
  const holder = { holderType: HOLDER, holderId: found.id }

  return inBookingTransaction(db, async (tx) => {
    const current = await tx.tableSession.findUnique({ where: { id: found.id } })
    if (current.version !== data.version) throw failure(409, 'SESSION_CHANGED')
    const needed = data.action === 'clear' ? 'CLEARING' : 'OPEN'
    if (current.status !== needed) throw failure(409, 'SESSION_NOT_OPEN')

    let change
    let extra = {}
    if (data.action === 'clear') {
      change = { status: 'CLOSED' }
    } else if (data.action === 'extend') {
      const endAt = addMinutes(new Date(Math.max(+current.expectedEndAt, +now)), data.minutes)
      extra = await extendHolder(tx, { scope, ...holder, endAt, now })
      change = { expectedEndAt: endAt }
    } else if (data.action === 'move') {
      const endAt = new Date(Math.max(+current.expectedEndAt, +addMinutes(now, MINIMUM_SITTING_MINUTES)))
      await assertUnoccupied(tx, scope, data.items, current.id, now)
      await releaseHolder(tx, { scope, ...holder, now })
      const result = await allocate(tx, { scope, ...holder, items: data.items, startAt: now, endAt })
      extra = { warnings: result.warnings }
      change = { expectedEndAt: endAt }
    } else {
      const resources = await listBranchResources(tx, scope)
      const tables = new Set(resources.filter((row) => !isPool(row)).map((row) => row.id))
      const held = (await listHolderAllocations(tx, scope, HOLDER, [current.id])).filter((row) => !row.releasedAt)
      await releaseHolder(tx, { scope, ...holder, now })
      if (current.reservationId) await completeSeatedReservation(tx, { scope, reservationId: current.reservationId, actorId: actorOf(viewer) })
      change = { status: held.some((row) => tables.has(row.resourceId)) ? 'CLEARING' : 'CLOSED', closedAt: now }
    }

    const written = await tx.tableSession.updateMany({
      where: { id: current.id, version: data.version }, data: { ...change, version: { increment: 1 } },
    })
    if (written.count !== 1) throw failure(409, 'SESSION_CHANGED')
    const updated = await tx.tableSession.findUnique({ where: { id: current.id } })
    await audit(tx, viewer, updated, data.action.toUpperCase(), data)
    return sessionDto(tx, scope, updated, extra)
  })
}
