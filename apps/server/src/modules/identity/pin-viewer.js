// @req FR-301 — a PIN unlock grants cashier access only, also for an OWNER.
// @spec SDD-115, ADR-127; BR-001; SEC-001
// @tested tests/unit/identity/pos-screen-lock-rules.test.js, tests/integration/pos-screen-lock.test.js
import { hasPermission, INVENTORY_MANAGE_PERMISSION, ORDER_WRITE_PERMISSION } from './rbac'
import { ownsBusiness, seesBusiness } from './viewer-authority'

const CASHIER_DOMAINS = ['commerce', 'inventory']
const CASHIER_PERMISSIONS = [ORDER_WRITE_PERMISSION, INVENTORY_MANAGE_PERMISSION]

/**
 * Narrow a resolved viewer to the counter Business. Built field by field, never
 * by spreading the full viewer: a grant added to the resolver later is absent
 * here until someone decides a cashier needs it.
 */
export function attenuateViewerForPin(viewer, businessId) {
  const visible = seesBusiness(viewer, businessId)
  const held = viewer.domainsByBusinessId?.[businessId] ?? []
  const domains = visible ? CASHIER_DOMAINS.filter((domain) => held.includes(domain)) : []
  const permissions = visible
    ? CASHIER_PERMISSIONS.filter((permission) => ownsBusiness(viewer, businessId) || hasPermission(viewer, businessId, permission))
    : []
  return {
    principal: viewer.principal,
    role: 'MEMBER',
    isPinSession: true,
    pinCounterBusinessId: businessId,
    isPlatform: false,
    isOperator: false,
    visibleBusinessIds: visible ? [businessId] : [],
    ownedBusinessIds: [],
    ownedTenantIds: [],
    domainsByBusinessId: visible ? { [businessId]: domains } : {},
    visibleDomains: domains,
    rolesByBusinessId: {},
    permissionsByBusinessId: visible ? { [businessId]: permissions } : {},
  }
}
