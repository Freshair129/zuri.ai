// @req FR-316 — the venue tablet: the names with a shift now or soon in its
//   Branch, and one punch with that person's PIN. The list carries no schedule,
//   lateness or contact data. A punch is stamped with server time and method PIN,
//   under the person's lock, once per request key.
// @spec ADR-132 D7; docs/architecture/staff-shifts/clock-pin-proposal.md §1, §5; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { TIME_PUNCH_TYPES } from '@/lib/validation/enums'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { listActiveEmployments } from '@/modules/people/application/employment-read'
import { verifyClockPin } from '@/modules/identity/clock-pin-service'
import { clockFailure } from '@/modules/identity/clock-device-service'
import { PIN_PATTERN } from '@/modules/identity/staff-pin'
import { effectivePunches, punchSequenceError } from '../domain/status'
import { clockStaff } from './clock-staff'
import { loadPolicy } from './setup-service'
import { inShiftTransaction, lockPeople } from './transaction'

const MINUTE = 60_000
// A shift is "soon" this long before it starts, or the venue's early clock-in if longer.
const SOON_MINUTES = 60
// How long after its end a shift someone is still clocked in on can be closed.
const OPEN_SLACK = 24 * 60 * MINUTE

const zClockPunch = z.object({
  personId: z.string().min(1).max(100),
  type: z.enum(TIME_PUNCH_TYPES),
  pin: z.string().regex(PIN_PATTERN),
  requestKey: z.string().min(8).max(64),
}).strict()

/** Published shifts of the Branch the tablet may act on, oldest first. */
async function clockShifts(db, branchId, now, personId) {
  const policy = await loadPolicy(db, branchId)
  const ahead = Math.max(SOON_MINUTES, policy.earlyClockInMinutes) * MINUTE
  const rows = await db.shift.findMany({
    where: {
      branchId, status: 'PUBLISHED', personId: personId ?? { not: null },
      startAt: { lte: new Date(+now + ahead) }, endAt: { gt: new Date(+now - OPEN_SLACK) },
    },
    include: { punches: true, person: { select: { displayName: true } } },
    orderBy: { startAt: 'asc' },
  })
  return rows.map((row) => {
    const punches = effectivePunches(row.punches)
    const clockedIn = punches.some((punch) => punch.type === 'IN')
    return { ...row, clockedIn, open: clockedIn && !punches.some((punch) => punch.type === 'OUT') }
  }).filter((row) => row.endAt > now || row.open)
}

export async function listClockNames(device, { db = prisma, now = new Date() } = {}) {
  const [branch, rows, employments] = await Promise.all([
    db.branch.findUnique({ where: { id: device.branchId }, select: { name: true } }),
    clockShifts(db, device.branchId, now),
    listActiveEmployments(db, device.businessId),
  ])
  const employed = new Set(employments.map((row) => row.personId))
  const names = new Map(rows.filter((row) => employed.has(row.personId)).map((row) => [row.personId, row.person.displayName]))
  const people = [...names].map(([personId, displayName]) => ({ personId, displayName }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'th'))
  return { branchName: branch?.name ?? null, serverNow: now, people }
}

/**
 * The shift a punch belongs to. A clock-in starts a shift not yet started;
 * anything else continues the open one, unless a later shift has begun since
 * (the missed clock-out is left for a manager, never guessed).
 */
function shiftFor(rows, type, now) {
  const upcoming = rows.filter((row) => row.endAt > now)
  const open = rows.filter((row) => row.open).at(-1)
  const current = open && !rows.some((row) => row.startAt > open.startAt && row.startAt <= now) ? open : null
  if (type === 'IN') return current && current.endAt > now ? current : upcoming.find((row) => !row.clockedIn) ?? upcoming[0]
  return current ?? upcoming[0]
}

export async function recordClockPunch(device, input, { db = prisma, env = process.env, now = new Date() } = {}) {
  const data = zClockPunch.parse(input)
  // The PIN comes first: without it nothing about the person's shifts is said.
  const { person } = await verifyClockPin(device, { personId: data.personId, pin: data.pin }, { db, env, now, staff: clockStaff })
  const scope = { tenantId: device.tenantId, businessId: device.businessId, branchId: device.branchId }
  const view = (punch) => ({ type: punch.type, at: punch.at, displayName: person.displayName })
  return inShiftTransaction(db, async (tx) => {
    await lockPeople(tx, scope, [person.id])
    const repeated = await tx.timePunch.findUnique({ where: { businessId_requestKey: { businessId: scope.businessId, requestKey: data.requestKey } } })
    if (repeated) {
      if (repeated.personId !== person.id || repeated.type !== data.type || repeated.method !== 'PIN') throw clockFailure(409, 'REQUEST_KEY_REUSED')
      return view(repeated)
    }
    const shift = shiftFor(await clockShifts(tx, scope.branchId, now, person.id), data.type, now)
    if (!shift) throw clockFailure(409, 'NO_SHIFT')
    const employment = (await listActiveEmployments(tx, scope.businessId)).find((entry) => entry.personId === person.id)
    if (!employment) throw clockFailure(401, 'PIN_INVALID')
    const row = {
      ...scope, shiftId: shift.id, employmentId: employment.id, personId: person.id, type: data.type, at: now,
      method: 'PIN', recordedByPersonId: person.id, requestKey: data.requestKey,
    }
    const problem = punchSequenceError([...shift.punches, row])
    if (problem) throw clockFailure(409, 'PUNCH_SEQUENCE', { details: [problem] })
    const created = await tx.timePunch.create({ data: row })
    await recordAudit(tx, {
      entityType: 'TIME_PUNCH', entityId: created.id, action: 'RECORDED', actorId: person.id,
      tenantId: scope.tenantId, businessId: scope.businessId,
      payload: { shiftId: shift.id, personId: person.id, type: data.type, at: now, method: 'PIN', clockDeviceId: device.id },
    })
    return view(created)
  })
}
