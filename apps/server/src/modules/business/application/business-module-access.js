// @req FR-308 — every API of a switchable module asks here: Business scope,
//   permission, then whether the Business has the module on. A hidden menu is
//   not a control. Restaurant and booking services both call this.
// @spec ADR-130; SEC-001; FR-072 (a refused scope looks like an unknown Business)
// @tested tests/integration/fr308-restaurant-modules.test.js
import { ownsBusiness, seesBusiness } from '@/modules/identity/viewer-authority'
import { hasPermission } from '@/modules/identity/rbac'
import { businessHasCapability } from '@/lib/business-capabilities'

const failure = (status, message) => Object.assign(new Error(message), { status })

/**
 * @param module one capability key, or a list of which at least one must be on
 * @param permission an identity permission key; a Business OWNER holds it implicitly
 * @returns the Business `{ id, tenantId, capabilitiesJson }` the caller may act on
 */
export async function assertModuleAccess(db, viewer, businessId, { module, permission }) {
  const modules = [module].flat().filter(Boolean)
  if (!modules.length || !permission) throw new Error('assertModuleAccess needs a module and a permission')
  const id = typeof businessId === 'string' ? businessId.trim() : ''
  if (!id || !seesBusiness(viewer, id) || !(ownsBusiness(viewer, id) || hasPermission(viewer, id, permission))) {
    throw failure(404, 'Business not found')
  }
  const business = await db.business.findUnique({ where: { id }, select: { id: true, tenantId: true, capabilitiesJson: true } })
  if (!business) throw failure(404, 'Business not found')
  if (!modules.some((key) => businessHasCapability(business, key))) throw failure(409, 'MODULE_DISABLED')
  return business
}

/** The Branch a request names, only when it belongs to that Business. */
export async function loadBranch(db, business, branchId) {
  const branch = branchId
    ? await db.branch.findUnique({ where: { id: String(branchId) }, select: { id: true, businessId: true } })
    : null
  if (!branch || branch.businessId !== business.id) throw failure(422, 'BRANCH_NOT_FOUND')
  return { tenantId: business.tenantId, businessId: business.id, branchId: branch.id }
}
