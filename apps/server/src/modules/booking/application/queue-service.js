// @req FR-310 — walk-in queue tickets per Branch and service day. Staff issue
//   and move them; no Customer is created. Only the hash of the customer's QR
//   token is stored. The board and the own-place view carry numbers only.
// @spec ADR-130; BR-001; SEC-001
// @tested tests/integration/fr310-walk-in-queue.test.js
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import prisma from '@/lib/db'
import {
  OPEN_QUEUE_TICKET_STATUSES, QUEUE_TICKET_STATUSES, QUEUE_TICKET_TRANSITIONS,
} from '@/lib/validation/enums'
import { businessHasCapability } from '@/lib/business-capabilities'
import { BOOKING_READ_PERMISSION, BOOKING_RESERVATION_WRITE_PERMISSION } from '@/modules/identity/rbac'
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { localDayMinute } from '../domain/availability'
import { bookingError, scopeData } from './allocation-service'

// How long a call stays on the display, and how long a customer's QR link answers.
const BOARD_WINDOW_MS = 12 * 3600_000
const DAY_MS = 24 * 3600_000
const RECENT_NUMBERS = 4

const actor = (viewer) => viewer?.principal?.id ?? null
export const hashToken = (token) => createHash('sha256').update(token, 'utf8').digest('hex')

const zIssue = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  partySize: z.number().int().min(1).max(1000),
  callingName: z.string().trim().min(1).max(60),
  phone: z.string().trim().max(40).nullable().optional(),
}).strict()

const zStatus = z.object({ version: z.number().int().positive(), status: z.enum(QUEUE_TICKET_STATUSES) }).strict()

const access = (db, viewer, businessId, permission = BOOKING_RESERVATION_WRITE_PERMISSION) =>
  assertModuleAccess(db, viewer, businessId, { module: 'walkInQueue', permission })

const publicRow = ({ publicTokenHash, ...ticket }) => ticket

/** Parties still waiting in front of this one, in its own Branch and service day. */
const countAhead = (db, ticket) => db.queueTicket.count({
  where: {
    branchId: ticket.branchId, serviceDay: ticket.serviceDay,
    status: 'WAITING', number: { lt: ticket.number },
  },
})

// Two devices can read the same highest number; the unique key refuses the
// second and it tries again. SQLite reports the same race as a timeout.
const isNumberRace = (error) => ['P2002', 'P2028', 'P2034', 'P1008'].includes(error?.code)

async function retryNumber(work, attempts = 8) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work()
    } catch (error) {
      if (attempt >= attempts || !isNumberRace(error)) throw error
    }
  }
}

export async function issueQueueTicket(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zIssue.parse(input)
  const business = await access(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const serviceDay = localDayMinute(now).serviceDay
  const publicToken = randomBytes(24).toString('base64url')

  const created = await retryNumber(() => db.$transaction(async (tx) => {
    const last = await tx.queueTicket.findFirst({
      where: { branchId: scope.branchId, serviceDay }, orderBy: { number: 'desc' }, select: { number: true },
    })
    const ticket = await tx.queueTicket.create({
      data: {
        ...scopeData(scope), serviceDay, number: (last?.number ?? 0) + 1,
        partySize: data.partySize, callingName: data.callingName, phone: data.phone || null,
        publicTokenHash: hashToken(publicToken), createdByPersonId: actor(viewer),
      },
    })
    // The audit trail names the number, never the person or the phone.
    await recordAudit(tx, {
      entityType: 'QUEUE_TICKET', entityId: ticket.id, action: 'CREATED', payload: { serviceDay, number: ticket.number },
      actorId: actor(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
    })
    return ticket
  }))

  return { ...publicRow(created), ahead: await countAhead(db, created), publicToken }
}

/** Today's tickets, plus any still open from an earlier day so they can be closed. */
export async function listQueueTickets({ businessId, branchId }, { db = prisma, viewer, now = new Date() } = {}) {
  const business = await access(db, viewer, businessId, BOOKING_READ_PERMISSION)
  const scope = await loadBranch(db, business, branchId)
  const serviceDay = localDayMinute(now).serviceDay
  const rows = await db.queueTicket.findMany({
    where: { ...scope, OR: [{ serviceDay }, { serviceDay: { lt: serviceDay }, status: { in: OPEN_QUEUE_TICKET_STATUSES } }] },
    orderBy: [{ serviceDay: 'asc' }, { number: 'asc' }],
  })
  return rows.map(publicRow)
}

/**
 * Call, skip, seat or cancel. A table-seating caller can pass `db` as its own
 * transaction client after it has authorized the Business itself.
 */
export async function setQueueTicketStatus(ticketId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version, status } = zStatus.parse(input)
  const found = await db.queueTicket.findUnique({ where: { id: String(ticketId) } })
  if (!found) throw bookingError(404, 'Ticket not found')
  await access(db, viewer, found.businessId)
  if (found.version !== version) throw bookingError(409, 'TICKET_CHANGED')
  if (!QUEUE_TICKET_TRANSITIONS[found.status].includes(status)) throw bookingError(409, 'TICKET_TRANSITION_REFUSED')

  const work = async (tx) => {
    const written = await tx.queueTicket.updateMany({
      where: { id: found.id, version },
      data: {
        status,
        ...(status === 'CALLED' ? { calledAt: now } : {}),
        ...(status === 'SEATED' ? { seatedAt: now } : {}),
        version: { increment: 1 },
      },
    })
    if (written.count !== 1) throw bookingError(409, 'TICKET_CHANGED')
    await recordAudit(tx, {
      entityType: 'QUEUE_TICKET', entityId: found.id, action: 'STATUS_CHANGED', payload: { from: found.status, to: status },
      actorId: actor(viewer), tenantId: found.tenantId, businessId: found.businessId,
    })
    return publicRow(await tx.queueTicket.findUnique({ where: { id: found.id } }))
  }
  return db.$transaction ? db.$transaction(work) : work(db)
}

/**
 * What a paired display may show: numbers only. The caller authorizes the scope
 * (identity's device token); nothing here reads a name or a phone number.
 */
export async function getQueueBoard(scope, { db = prisma, now = new Date() } = {}) {
  const calls = await db.queueTicket.findMany({
    where: {
      businessId: scope.businessId, branchId: scope.branchId,
      calledAt: { gte: new Date(now.getTime() - BOARD_WINDOW_MS) },
      status: { in: ['CALLED', 'SEATED'] },
    },
    select: { number: true, status: true },
    orderBy: [{ calledAt: 'desc' }, { number: 'desc' }],
    take: 30,
  })
  const current = calls.find((ticket) => ticket.status === 'CALLED') ?? null
  return {
    current: current?.number ?? null,
    recent: calls.filter((ticket) => ticket !== current).slice(0, RECENT_NUMBERS).map((ticket) => ticket.number),
    updatedAt: now,
  }
}

/** The customer's own place from the QR link. Unknown and expired look the same. */
export async function getTicketPlace(token, { db = prisma, now = new Date() } = {}) {
  const gone = () => bookingError(404, 'Ticket not found')
  if (typeof token !== 'string' || token.length < 16 || token.length > 128) throw gone()
  const ticket = await db.queueTicket.findUnique({ where: { publicTokenHash: hashToken(token) } })
  // A link answers on its own service day and the day after.
  if (!ticket || ticket.serviceDay < localDayMinute(new Date(now.getTime() - DAY_MS)).serviceDay) throw gone()
  const business = await db.business.findUnique({ where: { id: ticket.businessId }, select: { capabilitiesJson: true } })
  if (!business || !businessHasCapability(business, 'walkInQueue')) throw gone()
  const board = await getQueueBoard(ticket, { db, now })
  return { number: ticket.number, status: ticket.status, ahead: await countAhead(db, ticket), current: board.current, updatedAt: now }
}
