// @req FR-315 — the only writer of Shift: draft, edit, publish, cancel and copy a
//   week. Overlapping published shifts for one person in a Business are refused
//   under that person's lock, so concurrent edits cannot slip one through. A
//   shift across midnight belongs to its start day.
// @spec ADR-132; BR-001; SEC-001
// @tested tests/integration/fr315-shift-schedule.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { SHIFT_SOURCES } from '@/lib/validation/enums'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { findActiveEmployment, hasActiveEmployment, listActiveEmployments } from '@/modules/people/application/employment-read'
import { addDays, localDate, weekStart, zonedToUtc } from '../domain/time'
import { assertShiftManager, assertShiftReader, loadBranch, personOf, shiftError } from './shift-access'
import { assertPosition, clockMinute, durationBetween, loadPolicy, minuteClock, zClock } from './setup-service'
import { inShiftTransaction, lockPeople } from './transaction'

const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => addDays(v, 0) === v, 'unknown date')
const zId = z.string().min(1)
const fields = {
  workDate: zDate,
  startTime: zClock,
  endTime: zClock,
  breakMinutes: z.number().int().min(0).max(720),
  employmentId: zId.nullable(),
  positionId: zId.nullable(),
  source: z.enum(SHIFT_SOURCES),
  coversPersonId: zId.nullable(),
  note: z.string().trim().max(300).nullable(),
}
const zCreate = z.object({
  businessId: zId, branchId: zId, workDate: fields.workDate, startTime: fields.startTime, endTime: fields.endTime,
  breakMinutes: fields.breakMinutes.default(0), employmentId: fields.employmentId.optional(), positionId: fields.positionId.optional(),
  source: fields.source.default('PLANNED'), coversPersonId: fields.coversPersonId.optional(), note: fields.note.optional(),
}).strict()
const zUpdate = z.object({
  version: z.number().int().positive(),
  ...Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, schema.optional()])),
}).strict()
const zRange = z.object({ businessId: zId, branchId: zId, from: zDate, to: zDate }).strict()
  .refine((v) => v.from <= v.to && addDays(v.from, 62) >= v.to, 'from to to must be at most nine weeks')
const zCopy = z.object({ businessId: zId, branchId: zId, fromWeek: zDate, toWeek: zDate }).strict()

function audit(tx, viewer, scope, entityId, action, payload) {
  return recordAudit(tx, {
    entityType: 'SHIFT', entityId, action, payload, actorId: personOf(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
  })
}

const overlaps = (a, b) => a.startAt < b.endAt && b.startAt < a.endAt

/** Refuse when any candidate would share time with another published or candidate shift of the same person. */
async function assertNoOverlap(tx, businessId, candidates) {
  const people = candidates.filter((row) => row.personId)
  if (!people.length) return
  const published = await tx.shift.findMany({
    where: {
      businessId,
      status: 'PUBLISHED',
      personId: { in: people.map((row) => row.personId) },
      id: { notIn: candidates.map((row) => row.id).filter(Boolean) },
      endAt: { gt: new Date(Math.min(...people.map((row) => +row.startAt))) },
      startAt: { lt: new Date(Math.max(...people.map((row) => +row.endAt))) },
    },
  })
  const clashes = []
  people.forEach((row, index) => {
    for (const other of [...published, ...people.slice(0, index)]) {
      if (other.personId === row.personId && overlaps(row, other)) {
        clashes.push({ shiftId: row.id, conflictsWith: other.id, workDate: other.workDate })
      }
    }
  })
  if (clashes.length) throw shiftError(409, 'SHIFT_OVERLAP', clashes)
}

/** Turn a draft's local values into the row to store, checking every reference. */
async function compose(db, scope, values) {
  const policy = await loadPolicy(db, scope.branchId)
  const duration = durationBetween(values.startTime, values.endTime)
  if (values.breakMinutes >= duration) throw shiftError(422, 'BREAK_TOO_LONG')
  const start = clockMinute(values.startTime)
  const startAt = zonedToUtc(values.workDate, start, policy.timezone)
  const endAt = new Date(+startAt + duration * 60_000)
  let personId = null
  if (values.employmentId) {
    const employment = await findActiveEmployment(db, scope.businessId, values.employmentId)
    if (!employment) throw shiftError(422, 'EMPLOYMENT_NOT_ACTIVE')
    personId = employment.personId
  }
  if (values.coversPersonId) {
    if (values.coversPersonId === personId || !(await hasActiveEmployment(db, scope.businessId, values.coversPersonId))) {
      throw shiftError(422, 'COVERS_PERSON_INVALID')
    }
  }
  await assertPosition(db, scope.businessId, values.positionId)
  return {
    workDate: values.workDate, startAt, endAt, breakMinutes: values.breakMinutes,
    employmentId: values.employmentId ?? null, personId, positionId: values.positionId ?? null,
    source: values.source, coversPersonId: values.coversPersonId ?? null, note: values.note || null,
  }
}

async function loadManaged(db, viewer, id) {
  const shift = await db.shift.findUnique({ where: { id } })
  if (!shift) throw shiftError(404, 'Shift not found')
  const business = await assertShiftManager(db, viewer, shift.businessId)
  return { shift, scope: { tenantId: business.tenantId, businessId: business.id, branchId: shift.branchId } }
}

export async function createShift(input, { db = prisma, viewer } = {}) {
  const data = zCreate.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const row = await compose(db, scope, data)
  return inShiftTransaction(db, async (tx) => {
    const created = await tx.shift.create({ data: { ...scope, ...row } })
    await audit(tx, viewer, scope, created.id, 'DRAFTED', { workDate: created.workDate, personId: created.personId })
    return created
  })
}

export async function updateShift(id, input, { db = prisma, viewer } = {}) {
  const { version, ...changes } = zUpdate.parse(input)
  const { shift, scope } = await loadManaged(db, viewer, id)
  if (shift.status === 'CANCELLED') throw shiftError(409, 'SHIFT_CANCELLED')
  const policy = await loadPolicy(db, shift.branchId)
  const local = (instant) => minuteClock(Math.round((instant - zonedToUtc(shift.workDate, 0, policy.timezone)) / 60_000) % 1440)
  const row = await compose(db, scope, {
    workDate: shift.workDate, startTime: local(shift.startAt), endTime: local(shift.endAt), breakMinutes: shift.breakMinutes,
    employmentId: shift.employmentId, positionId: shift.positionId, source: shift.source,
    coversPersonId: shift.coversPersonId, note: shift.note, ...changes,
  })
  return inShiftTransaction(db, async (tx) => {
    await lockPeople(tx, scope, [row.personId, shift.personId].filter(Boolean))
    if (row.personId !== shift.personId && await tx.timePunch.count({ where: { shiftId: id } })) throw shiftError(409, 'SHIFT_HAS_PUNCHES')
    if (shift.status === 'PUBLISHED') await assertNoOverlap(tx, scope.businessId, [{ id, ...row }])
    const written = await tx.shift.updateMany({ where: { id, version }, data: { ...row, version: { increment: 1 } } })
    if (!written.count) throw shiftError(409, 'SHIFT_CHANGED')
    await audit(tx, viewer, scope, id, 'CHANGED', { from: { personId: shift.personId, startAt: shift.startAt, endAt: shift.endAt }, to: { personId: row.personId, startAt: row.startAt, endAt: row.endAt } })
    return tx.shift.findUnique({ where: { id } })
  })
}

/** A draft is removed; a published shift is kept as CANCELLED. */
export async function cancelShift(id, input, { db = prisma, viewer } = {}) {
  const { version } = z.object({ version: z.number().int().positive() }).strict().parse(input)
  const { shift, scope } = await loadManaged(db, viewer, id)
  if (shift.status === 'CANCELLED') throw shiftError(409, 'SHIFT_CANCELLED')
  return inShiftTransaction(db, async (tx) => {
    await lockPeople(tx, scope, shift.personId ? [shift.personId] : [])
    if (await tx.timePunch.count({ where: { shiftId: id } })) throw shiftError(409, 'SHIFT_HAS_PUNCHES')
    const where = { id, version }
    const written = shift.status === 'DRAFT'
      ? await tx.shift.deleteMany({ where })
      : await tx.shift.updateMany({ where, data: { status: 'CANCELLED', version: { increment: 1 } } })
    if (!written.count) throw shiftError(409, 'SHIFT_CHANGED')
    await audit(tx, viewer, scope, id, shift.status === 'DRAFT' ? 'DELETED' : 'CANCELLED', { workDate: shift.workDate, personId: shift.personId })
    return { id }
  })
}

/** Publish every draft of the Branch whose start day is in the range, or none. */
export async function publishShifts(input, { db = prisma, viewer } = {}) {
  const data = zRange.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const where = { branchId: scope.branchId, status: 'DRAFT', workDate: { gte: data.from, lte: data.to } }
  const employed = new Set((await listActiveEmployments(db, business.id)).map((row) => row.id))
  const people = (rows) => [...new Set(rows.map((row) => row.personId).filter(Boolean))].sort()
  const planned = people(await db.shift.findMany({ where }))
  return inShiftTransaction(db, async (tx) => {
    await lockPeople(tx, scope, planned)
    const drafts = await tx.shift.findMany({ where, orderBy: { startAt: 'asc' } })
    if (people(drafts).some((id) => !planned.includes(id))) throw shiftError(409, 'SHIFT_CHANGED')
    const inactive = drafts.filter((row) => row.employmentId && !employed.has(row.employmentId))
    if (inactive.length) throw shiftError(409, 'EMPLOYMENT_NOT_ACTIVE', inactive.map((row) => ({ shiftId: row.id, workDate: row.workDate })))
    await assertNoOverlap(tx, business.id, drafts)
    const publishedAt = new Date()
    for (const row of drafts) {
      const written = await tx.shift.updateMany({
        where: { id: row.id, version: row.version }, data: { status: 'PUBLISHED', publishedAt, version: { increment: 1 } },
      })
      if (!written.count) throw shiftError(409, 'SHIFT_CHANGED')
      await audit(tx, viewer, scope, row.id, 'PUBLISHED', { workDate: row.workDate, personId: row.personId })
    }
    return { published: drafts.length }
  })
}

/** Copy the planned shifts of one week into another as drafts. Running it twice adds nothing. */
export async function copyShiftWeek(input, { db = prisma, viewer } = {}) {
  const data = zCopy.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const [from, to] = [weekStart(data.fromWeek), weekStart(data.toWeek)]
  if (from === to) throw shiftError(422, 'SAME_WEEK')
  const shiftDays = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
  const policy = await loadPolicy(db, scope.branchId)
  const employed = new Set((await listActiveEmployments(db, business.id)).map((row) => row.id))
  const week = (start) => ({ branchId: scope.branchId, status: { not: 'CANCELLED' }, workDate: { gte: start, lte: addDays(start, 6) } })
  const source = await db.shift.findMany({ where: { ...week(from), source: 'PLANNED' }, orderBy: { startAt: 'asc' } })
  return inShiftTransaction(db, async (tx) => {
    const key = (row) => [row.workDate, +row.startAt, +row.endAt, row.employmentId, row.positionId].join('|')
    const present = new Map()
    for (const row of await tx.shift.findMany({ where: week(to) })) present.set(key(row), (present.get(key(row)) ?? 0) + 1)
    const skipped = []
    let created = 0
    for (const row of source) {
      if (row.employmentId && !employed.has(row.employmentId)) {
        skipped.push({ shiftId: row.id, reason: 'EMPLOYMENT_NOT_ACTIVE' })
        continue
      }
      const workDate = addDays(row.workDate, shiftDays)
      const minute = Math.round((row.startAt - zonedToUtc(row.workDate, 0, policy.timezone)) / 60_000)
      const startAt = zonedToUtc(workDate, minute, policy.timezone)
      const next = {
        workDate, startAt, endAt: new Date(+startAt + (row.endAt - row.startAt)), breakMinutes: row.breakMinutes,
        employmentId: row.employmentId, personId: row.personId, positionId: row.positionId,
      }
      // Counted, so two identical open shifts of the source week copy as two.
      if (present.get(key(next))) {
        present.set(key(next), present.get(key(next)) - 1)
        continue
      }
      const draft = await tx.shift.create({ data: { ...scope, ...next } })
      await audit(tx, viewer, scope, draft.id, 'COPIED', { fromShiftId: row.id, workDate })
      created += 1
    }
    return { created, skipped }
  })
}

/** The schedule of a date range. Staff see published shifts, and notes only on their own. */
export async function listShifts(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zRange.parse(input)
  const { business, canManage, personId } = await assertShiftReader(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const policy = await loadPolicy(db, scope.branchId)
  const rows = await db.shift.findMany({
    where: {
      branchId: scope.branchId,
      workDate: { gte: data.from, lte: data.to },
      status: canManage ? { not: 'CANCELLED' } : 'PUBLISHED',
    },
    include: { person: { select: { displayName: true } }, position: { select: { name: true } } },
    orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }],
  })
  const clock = (row, instant) => minuteClock(Math.round((instant - zonedToUtc(row.workDate, 0, policy.timezone)) / 60_000) % 1440)
  return {
    canManage,
    today: localDate(now, policy.timezone),
    shifts: rows.map((row) => ({
      id: row.id, version: row.version, workDate: row.workDate, status: row.status, source: row.source,
      startAt: row.startAt, endAt: row.endAt, startTime: clock(row, row.startAt), endTime: clock(row, row.endAt),
      breakMinutes: row.breakMinutes, employmentId: row.employmentId, personId: row.personId,
      name: row.person?.displayName ?? null, positionId: row.positionId, position: row.position?.name ?? null,
      coversPersonId: row.coversPersonId, mine: Boolean(personId && row.personId === personId),
      ...(canManage || (personId && row.personId === personId) ? { note: row.note } : {}),
    })),
  }
}
