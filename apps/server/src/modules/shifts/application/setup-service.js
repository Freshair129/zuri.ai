// @req FR-315 — venue settings, positions, shift templates and each person's
//   working term. Staff read only the settings and Branches.
// @spec ADR-132; BR-001; SEC-001
// @tested tests/integration/fr315-shift-schedule.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { SHIFT_RECORD_STATUSES, STAFF_WORK_TERMS } from '@/lib/validation/enums'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { hasActiveEmployment, listActiveEmployments } from '@/modules/people/application/employment-read'
import { isTimeZone } from '../domain/time'
import { assertShiftManager, assertShiftReader, loadBranch, personOf, shiftError } from './shift-access'
import { inShiftTransaction, lockPeople } from './transaction'

export const DEFAULT_POLICY = Object.freeze({ timezone: 'Asia/Bangkok', graceMinutes: 5, earlyClockInMinutes: 15, endingSoonMinutes: 30 })

export const zClock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time must be HH:MM')
export const clockMinute = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
export const minuteClock = (minute) => `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
/** Start to end in minutes; an end at or before the start is on the next day. */
export const durationBetween = (startTime, endTime) => (clockMinute(endTime) - clockMinute(startTime) + 1440) % 1440 || 1440

const zPolicy = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  timezone: z.string().trim().refine(isTimeZone, 'unknown time zone').optional(),
  graceMinutes: z.number().int().min(0).max(60).optional(),
  earlyClockInMinutes: z.number().int().min(0).max(240).optional(),
  endingSoonMinutes: z.number().int().min(0).max(240).optional(),
}).strict()

const zPosition = z.object({ businessId: z.string().min(1), name: z.string().trim().min(1).max(60) }).strict()

const zTemplate = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  startTime: zClock,
  endTime: zClock,
  breakMinutes: z.number().int().min(0).max(720).default(0),
  positionId: z.string().min(1).nullable().optional(),
}).strict()

const zTemplateUpdate = z.object({ version: z.number().int().positive(), status: z.enum(SHIFT_RECORD_STATUSES) }).strict()
const zTerm = z.object({ businessId: z.string().min(1), personId: z.string().min(1), term: z.enum(STAFF_WORK_TERMS) }).strict()

export async function loadPolicy(db, branchId) {
  return (await db.shiftPolicy.findUnique({ where: { branchId } })) ?? { ...DEFAULT_POLICY, branchId, version: 0 }
}

const templateView = (row) => ({
  id: row.id, version: row.version, name: row.name, positionId: row.positionId, breakMinutes: row.breakMinutes,
  startTime: minuteClock(row.startMinute), endTime: minuteClock((row.startMinute + row.durationMinutes) % 1440),
})

function audit(tx, viewer, scope, entityType, entityId, action, payload) {
  return recordAudit(tx, {
    entityType, entityId, action, payload, actorId: personOf(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
  })
}

const nameTaken = (error) => (error?.code === 'P2002' ? shiftError(409, 'NAME_TAKEN') : error)

export async function getShiftSetup({ businessId, branchId }, { db = prisma, viewer } = {}) {
  const { business, canManage, personId } = await assertShiftReader(db, viewer, businessId)
  const branches = await db.branch.findMany({
    where: { businessId: business.id, status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' },
  })
  const selected = branchId ? (await loadBranch(db, business, branchId)).branchId : branches[0]?.id ?? null
  const base = { canManage, personId, branches, branchId: selected, policy: selected ? await loadPolicy(db, selected) : null }
  if (!canManage) return base
  const [positions, templates, employments, profiles] = await Promise.all([
    db.workPosition.findMany({ where: { businessId: business.id, status: 'ACTIVE' }, orderBy: { name: 'asc' } }),
    selected ? db.shiftTemplate.findMany({ where: { branchId: selected, status: 'ACTIVE' }, orderBy: { startMinute: 'asc' } }) : [],
    listActiveEmployments(db, business.id),
    db.staffWorkProfile.findMany({ where: { businessId: business.id } }),
  ])
  const terms = new Map(profiles.map((row) => [row.personId, row.term]))
  return {
    ...base,
    positions: positions.map(({ id, name }) => ({ id, name })),
    templates: templates.map(templateView),
    staff: employments.map((row) => ({
      employmentId: row.id, personId: row.personId, displayName: row.person.displayName,
      branchId: row.branchId, term: terms.get(row.personId) ?? 'REGULAR',
    })),
  }
}

export async function saveShiftPolicy(input, { db = prisma, viewer } = {}) {
  const { businessId, branchId, ...changes } = zPolicy.parse(input)
  const business = await assertShiftManager(db, viewer, businessId)
  const scope = await loadBranch(db, business, branchId)
  return inShiftTransaction(db, async (tx) => {
    const row = await tx.shiftPolicy.upsert({
      where: { branchId: scope.branchId },
      create: { ...scope, ...changes },
      update: { ...changes, version: { increment: 1 } },
    })
    await audit(tx, viewer, scope, 'SHIFT_POLICY', row.id, 'SAVED', changes)
    return row
  })
}

export async function createWorkPosition(input, { db = prisma, viewer } = {}) {
  const data = zPosition.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const scope = { tenantId: business.tenantId, businessId: business.id }
  try {
    return await db.$transaction(async (tx) => {
      const row = await tx.workPosition.create({ data: { ...scope, name: data.name } })
      await audit(tx, viewer, scope, 'WORK_POSITION', row.id, 'CREATED', { name: row.name })
      return row
    })
  } catch (error) {
    throw nameTaken(error)
  }
}

export async function assertPosition(db, businessId, positionId) {
  if (!positionId) return
  const row = await db.workPosition.findUnique({ where: { id: positionId } })
  if (!row || row.businessId !== businessId || row.status !== 'ACTIVE') throw shiftError(422, 'POSITION_NOT_FOUND')
}

export async function createShiftTemplate(input, { db = prisma, viewer } = {}) {
  const data = zTemplate.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const durationMinutes = durationBetween(data.startTime, data.endTime)
  if (data.breakMinutes >= durationMinutes) throw shiftError(422, 'BREAK_TOO_LONG')
  await assertPosition(db, business.id, data.positionId)
  try {
    return await db.$transaction(async (tx) => {
      const row = await tx.shiftTemplate.create({
        data: {
          ...scope, name: data.name, startMinute: clockMinute(data.startTime), durationMinutes,
          breakMinutes: data.breakMinutes, positionId: data.positionId ?? null,
        },
      })
      await audit(tx, viewer, scope, 'SHIFT_TEMPLATE', row.id, 'CREATED', { name: row.name })
      return templateView(row)
    })
  } catch (error) {
    throw nameTaken(error)
  }
}

export async function updateShiftTemplate(id, input, { db = prisma, viewer } = {}) {
  const data = zTemplateUpdate.parse(input)
  const existing = await db.shiftTemplate.findUnique({ where: { id } })
  if (!existing) throw shiftError(404, 'Template not found')
  const business = await assertShiftManager(db, viewer, existing.businessId)
  const scope = { tenantId: business.tenantId, businessId: business.id }
  return db.$transaction(async (tx) => {
    const written = await tx.shiftTemplate.updateMany({
      where: { id, version: data.version }, data: { status: data.status, version: { increment: 1 } },
    })
    if (!written.count) throw shiftError(409, 'TEMPLATE_CHANGED')
    await audit(tx, viewer, scope, 'SHIFT_TEMPLATE', id, data.status === 'ARCHIVED' ? 'ARCHIVED' : 'RESTORED', {})
    return { id, status: data.status }
  })
}

export async function setStaffTerm(input, { db = prisma, viewer } = {}) {
  const data = zTerm.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const scope = { tenantId: business.tenantId, businessId: business.id }
  if (!(await hasActiveEmployment(db, business.id, data.personId))) throw shiftError(422, 'EMPLOYMENT_NOT_ACTIVE')
  return inShiftTransaction(db, async (tx) => {
    await lockPeople(tx, scope, [data.personId])
    await tx.staffWorkProfile.updateMany({ where: { businessId: business.id, personId: data.personId }, data: { term: data.term } })
    await audit(tx, viewer, scope, 'STAFF_WORK_PROFILE', data.personId, 'TERM_SET', { term: data.term })
    return { personId: data.personId, term: data.term }
  })
}
