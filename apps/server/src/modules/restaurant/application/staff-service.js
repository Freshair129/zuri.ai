// @req FR-312 — staff assignments per shift on a zone, room or table. Only a
//   person with an ACTIVE Employment in the Business and Branch can be
//   assigned. An assignment changes neither availability nor any permission.
// @spec ADR-130 section 7
// @tested tests/integration/fr311-floor-and-seating.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { RESTAURANT_FLOOR_WRITE_PERMISSION, RESTAURANT_READ_PERMISSION } from '@/modules/identity/rbac'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { listBranchResources } from '@/modules/booking/application/floor-contract'
import { isPool, localDayMinute } from '@/modules/booking/domain/availability'
import { listAssignableStaff } from '@/modules/people/application/assignable-staff-reader'
import { actorOf, failure, floorScope } from './shared'

const instant = z.string().datetime({ offset: true }).transform((value) => new Date(value))
const zRead = z.object({ businessId: z.string().min(1), branchId: z.string().min(1) }).passthrough()
const zAssign = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  resourceId: z.string().min(1),
  personId: z.string().min(1),
  startAt: instant,
  endAt: instant,
}).strict()

/** Assignments that are on now or later, or that start on today's service day. */
export async function readAssignments(db, scope, now) {
  const rows = await db.floorStaffAssignment.findMany({
    where: {
      businessId: scope.businessId, branchId: scope.branchId,
      OR: [{ endAt: { gt: now } }, { serviceDay: localDayMinute(now).serviceDay }],
    },
    include: { person: { select: { displayName: true } } },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
  })
  // Someone later on leave or ended is not shown as on duty.
  const active = new Set((await listAssignableStaff(db, { ...scope, now })).map((row) => row.personId))
  return rows.filter((row) => active.has(row.personId)).map(({ person, ...row }) => ({
    id: row.id, resourceId: row.resourceId, personId: row.personId, displayName: person.displayName,
    serviceDay: row.serviceDay, startAt: row.startAt, endAt: row.endAt,
  }))
}

export async function listStaff(input, { db = prisma, viewer, now = new Date() } = {}) {
  const scope = await floorScope(db, viewer, zRead.parse(input), RESTAURANT_READ_PERMISSION)
  return {
    assignable: await listAssignableStaff(db, { ...scope, now }),
    assignments: await readAssignments(db, scope, now),
  }
}

export async function assignStaff(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zAssign.parse(input)
  const scope = await floorScope(db, viewer, data, RESTAURANT_FLOOR_WRITE_PERMISSION)
  if (!(data.endAt > data.startAt) || data.endAt - data.startAt > 24 * 3600000) throw failure(422, 'INTERVAL_INVALID')
  const resource = (await listBranchResources(db, scope)).find((row) => row.id === data.resourceId)
  if (!resource || isPool(resource) || resource.status !== 'ACTIVE') throw failure(422, 'RESOURCE_NOT_FOUND')
  const assignable = await listAssignableStaff(db, { ...scope, now })
  if (!assignable.some((row) => row.personId === data.personId)) throw failure(422, 'PERSON_NOT_ASSIGNABLE')
  return db.$transaction(async (tx) => {
    const clash = await tx.floorStaffAssignment.findFirst({
      where: { resourceId: data.resourceId, personId: data.personId, startAt: { lt: data.endAt }, endAt: { gt: data.startAt } },
    })
    if (clash) throw failure(409, 'ASSIGNMENT_OVERLAPS')
    const created = await tx.floorStaffAssignment.create({
      data: {
        ...scope, resourceId: data.resourceId, personId: data.personId, startAt: data.startAt, endAt: data.endAt,
        serviceDay: localDayMinute(data.startAt).serviceDay, createdByPersonId: actorOf(viewer),
      },
    })
    await recordAudit(tx, {
      entityType: 'FLOOR_STAFF_ASSIGNMENT', entityId: created.id, action: 'CREATED',
      payload: { resourceId: data.resourceId, personId: data.personId },
      actorId: actorOf(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
    })
    return created
  })
}

export async function removeStaffAssignment(assignmentId, { db = prisma, viewer } = {}) {
  const found = await db.floorStaffAssignment.findUnique({ where: { id: String(assignmentId) } })
  if (!found) throw failure(404, 'Assignment not found')
  const scope = await floorScope(db, viewer, found, RESTAURANT_FLOOR_WRITE_PERMISSION)
  await db.$transaction(async (tx) => {
    await tx.floorStaffAssignment.delete({ where: { id: found.id } })
    await recordAudit(tx, {
      entityType: 'FLOOR_STAFF_ASSIGNMENT', entityId: found.id, action: 'REMOVED',
      payload: { resourceId: found.resourceId, personId: found.personId },
      actorId: actorOf(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
    })
  })
  return { removed: true }
}
