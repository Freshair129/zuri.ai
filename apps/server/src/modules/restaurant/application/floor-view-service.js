// @req FR-311, FR-312 — what the staff floor plan reads: the published version
//   only, with table states and staff on duty computed on top of it.
// @spec ADR-131 decisions 3 and 4 (overlays are never stored, never sent to a
//   public display; this read needs a restaurant permission)
// @tested tests/integration/fr311-floor-and-seating.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import {
  RESTAURANT_FLOOR_WRITE_PERMISSION, RESTAURANT_READ_PERMISSION, RESTAURANT_SESSION_WRITE_PERMISSION,
} from '@/modules/identity/rbac'
import { listBranchResources, listHolderAllocations, listLiveClaims, listSeatable } from '@/modules/booking/application/floor-contract'
import { assertModuleAccess } from '@/modules/business/application/business-module-access'
import { localDayMinute } from '@/modules/booking/domain/availability'
import { effectiveStaff, resourceStates } from '../domain/floor-state'
import { readPlanDoc } from './plan-document'
import { readAssignments } from './staff-service'
import { floorScope, may } from './shared'

const zRead = z.object({ businessId: z.string().min(1), branchId: z.string().min(1) }).passthrough()

/** The Branches of the Business a floor plan can be opened for. */
export async function listFloorBranches({ businessId }, { db = prisma, viewer } = {}) {
  const business = await assertModuleAccess(db, viewer, businessId, { module: 'tableService', permission: RESTAURANT_READ_PERMISSION })
  const branches = await db.branch.findMany({
    where: { businessId: business.id, status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { id: true, name: true },
  })
  return { branches }
}

export async function getFloorView(input, { db = prisma, viewer, now = new Date() } = {}) {
  const scope = await floorScope(db, viewer, zRead.parse(input), RESTAURANT_READ_PERMISSION)
  const plan = await db.floorPlan.findUnique({ where: { branchId: scope.branchId } })
  const published = plan?.publishedVersionId
    ? await db.floorPlanVersion.findUnique({ where: { id: plan.publishedVersionId }, select: { number: true } })
    : null
  const resources = await listBranchResources(db, scope)
  const sessions = await db.tableSession.findMany({
    where: { businessId: scope.businessId, branchId: scope.branchId, status: { in: ['OPEN', 'CLEARING'] } },
    orderBy: { openedAt: 'asc' },
  })
  const { allocations, blocks } = await listLiveClaims(db, scope, now)
  const held = await listHolderAllocations(db, scope, 'TABLE_SESSION', sessions.map((row) => row.id))
  const claims = [...allocations.filter((row) => row.holderType !== 'TABLE_SESSION'), ...held]
  const today = localDayMinute(now).serviceDay
  const { reservations, queue } = await listSeatable(db, scope, {
    from: now, to: new Date(+new Date(`${today}T00:00:00+07:00`) + 30 * 3600000), serviceDay: today,
  })
  const assignments = await readAssignments(db, scope, now)
  return {
    now,
    plan: published ? { number: published.number, doc: await readPlanDoc(db, plan.publishedVersionId) } : null,
    resources,
    sessions: sessions.map((session) => ({
      ...session,
      resourceIds: held.filter((row) => row.holderId === session.id && (!row.releasedAt || +row.releasedAt === +session.closedAt)).map((row) => row.resourceId),
    })),
    reservations: reservations.map((reservation) => ({
      ...reservation,
      resourceIds: allocations.filter((row) => row.holderType === 'RESERVATION' && row.holderId === reservation.id).map((row) => row.resourceId),
    })),
    queue,
    states: resourceStates({ resources, sessions, allocations: claims, blocks, now }),
    staff: effectiveStaff({ resources, assignments, now }),
    assignments,
    permissions: {
      editFloor: may(viewer, scope.businessId, RESTAURANT_FLOOR_WRITE_PERMISSION),
      seat: may(viewer, scope.businessId, RESTAURANT_SESSION_WRITE_PERMISSION),
    },
  }
}
