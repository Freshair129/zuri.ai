// @req FR-315 — who may see or manage a Business's shifts: the module must be on,
//   the Business visible with the `people` domain, and either shift management
//   (OWNER, or the permission no role grants yet) or an ACTIVE Employment here.
//   A refused scope looks like an unknown Business; a shift grants no access.
// @spec ADR-132; SEC-001; FR-072
// @tested tests/integration/fr315-shift-schedule.test.js
import { ownsBusiness, seesBusiness } from '@/modules/identity/viewer-authority'
import { assertDomainVisible } from '@/modules/identity/viewer-domains'
import { hasPermission, SHIFTS_MANAGE_PERMISSION } from '@/modules/identity/rbac'
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { hasActiveEmployment } from '@/modules/people/application/employment-read'
import { businessHasCapability } from '@/lib/business-capabilities'

export const shiftError = (status, message, details) => Object.assign(new Error(message), { status, ...(details ? { details } : {}) })
export const personOf = (viewer) => viewer?.principal?.id ?? null

/** A shift manager of the Business, or a refusal. */
export async function assertShiftManager(db, viewer, businessId) {
  assertDomainVisible(viewer, businessId, 'people')
  return assertModuleAccess(db, viewer, businessId, { module: 'shifts', permission: SHIFTS_MANAGE_PERMISSION })
}

/** A manager, or an employed person who may read published shifts. */
export async function assertShiftReader(db, viewer, businessId) {
  const id = typeof businessId === 'string' ? businessId.trim() : ''
  const unknown = () => shiftError(404, 'Business not found')
  if (!id || !seesBusiness(viewer, id)) throw unknown()
  assertDomainVisible(viewer, id, 'people')
  const manager = ownsBusiness(viewer, id) || hasPermission(viewer, id, SHIFTS_MANAGE_PERMISSION)
  if (!manager && !(await hasActiveEmployment(db, id, personOf(viewer)))) throw unknown()
  const business = await db.business.findUnique({ where: { id }, select: { id: true, tenantId: true, capabilitiesJson: true } })
  if (!business) throw unknown()
  if (!businessHasCapability(business, 'shifts')) throw shiftError(409, 'MODULE_DISABLED')
  return { business, canManage: manager, personId: personOf(viewer) }
}

export { loadBranch }
