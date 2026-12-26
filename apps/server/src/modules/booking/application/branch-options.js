// @req FR-309 — the Branches a booking screen can work in. A read of the
//   Business hierarchy, behind the same module gate as every booking API.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr310-walk-in-queue.test.js
import prisma from '@/lib/db'
import { BOOKING_READ_PERMISSION } from '@/modules/identity/rbac'
import { assertModuleAccess } from '@/modules/business/application/business-module-access'
import { RESOURCE_MODULES } from './resource-service'

export async function listBranches({ businessId }, { db = prisma, viewer } = {}) {
  const business = await assertModuleAccess(db, viewer, businessId, { module: RESOURCE_MODULES, permission: BOOKING_READ_PERMISSION })
  return db.branch.findMany({
    where: { businessId: business.id, status: 'ACTIVE' },
    select: { id: true, code: true, name: true, kind: true },
    orderBy: { createdAt: 'asc' },
  })
}
