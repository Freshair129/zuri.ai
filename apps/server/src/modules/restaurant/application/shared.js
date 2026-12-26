// @req FR-311, FR-312, FR-314 — one gate for every restaurant floor service:
//   Business scope, permission, the tableService module, then the Branch.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr311-floor-and-seating.test.js
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { ownsBusiness } from '@/modules/identity/viewer-authority'
import { hasPermission } from '@/modules/identity/rbac'

export const failure = (status, message, details) => Object.assign(new Error(message), { status, ...(details ? { details } : {}) })
export const actorOf = (viewer) => viewer?.principal?.id ?? null

export async function floorScope(db, viewer, { businessId, branchId }, permission) {
  const business = await assertModuleAccess(db, viewer, businessId, { module: 'tableService', permission })
  return loadBranch(db, business, branchId)
}

export const may = (viewer, businessId, permission) =>
  ownsBusiness(viewer, businessId) || hasPermission(viewer, businessId, permission)
