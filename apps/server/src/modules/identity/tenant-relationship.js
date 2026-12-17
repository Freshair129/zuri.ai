// @req FR-038, FR-036 — a Membership is granted only to a Person who already
//   has an established relationship with the Business's Tenant.
// @req FR-104 — an owner-assisted password reset is confined to a Person whose
//   whole standing lies inside the scope the minting owner governs.
// @spec SEC-001, SEC-003, BR-001, BR-016
// @tested tests/integration/tenant-relationship-boundary.test.js
//
// Both rules exist because this installation accepts public signup, so two
// Tenants are not one organisation and "this Person exists" is not consent.
// They live here, once, because the grant is reachable from two lanes
// (identity's permissions surface and project-manager's team screen): a rule
// applied by hand at each site is correct only at the sites someone remembered
// (viewer-authority.js says the same of the ownership predicate).
import prisma from '@/lib/db'
import { LIVE_ACCESS_STATUSES } from '@/lib/validation/enums'
import { ownsBusiness, ownsTenant } from './viewer-authority'

const unique = (values) => [...new Set(values.filter(Boolean))]
const isTenantWide = (membership) => membership.scopeType === 'TENANT' || !membership.businessId
const isExpired = (membership, now) =>
  Boolean(membership.expiresAt) && new Date(membership.expiresAt).getTime() <= now

/**
 * Find a Person by `match`, but only if they already stand in an established
 * relationship with `tenantId`:
 *
 *  - an ACTIVE WorkspaceMembership in the Tenant's Portfolio — they accepted an
 *    invitation into that Workspace, or created it; or
 *  - an ACTIVE, unexpired Membership anywhere in the same Tenant.
 *
 * `rosterBusinessId` additionally admits a Person who already has a Membership
 * row on that one Business in any status. That is not a relationship that
 * justifies a new grant — it only lets the caller answer "already a member"
 * for someone its own roster already lists, instead of "no such person".
 *
 * A Person who exists but has no such relationship is NOT returned, by the same
 * single query that returns nothing for a Person who does not exist. Callers
 * therefore cannot tell the two apart, and neither can whoever is asking them:
 * the lookup is not an account oracle (SEC-001).
 */
export async function findPersonRelatedToTenant({
  match,
  tenantId,
  rosterBusinessId = null,
  select = { id: true, code: true, displayName: true },
  db = prisma,
  now = Date.now(),
} = {}) {
  if (!match || typeof tenantId !== 'string' || !tenantId) return null
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { portfolioId: true } })
  if (!tenant) return null

  const at = new Date(now)
  return db.person.findFirst({
    where: {
      AND: [
        match,
        {
          OR: [
            { workspaceMemberships: { some: { portfolioId: tenant.portfolioId, status: 'ACTIVE' } } },
            {
              memberships: {
                some: {
                  tenantId,
                  status: 'ACTIVE',
                  OR: [{ expiresAt: null }, { expiresAt: { gt: at } }],
                },
              },
            },
            ...(rosterBusinessId ? [{ memberships: { some: { businessId: rosterBusinessId } } }] : []),
          ],
        },
      ],
    },
    select,
  })
}

/**
 * May this non-operator owner mint a password reset for `personId`?
 *
 * A reset hands the minter the target's whole account, so governing one of the
 * target's Memberships is not enough: every other thing that account can reach
 * comes with it. All of the following must hold.
 *
 *  1. The target holds an ACTIVE, unexpired Membership on a Business the caller
 *     owns.
 *  2. The target holds no platform grant (installation operator, superadmin).
 *  3. The target holds no live Membership and no live RoleBinding in a Tenant
 *     other than the Tenants of the caller's owned Businesses.
 *  4. The target holds OWNER authority over no Business or Tenant the caller
 *     does not also own.
 *  5. The target holds no ACTIVE WorkspaceMembership outside the Portfolios of
 *     those same Tenants.
 *
 * Every "elsewhere" test reads conservatively — an expired or suspended grant
 * still counts as standing elsewhere — while the one positive test (1) reads
 * strictly. Returns a boolean only: the caller answers every refusal with one
 * message, so which condition failed is never observable.
 */
export async function ownerMayResetPerson(viewer, personId, { db = prisma, now = Date.now() } = {}) {
  if (typeof personId !== 'string' || !personId) return false
  const owned = Array.isArray(viewer?.ownedBusinessIds) ? unique(viewer.ownedBusinessIds) : []
  if (owned.length === 0) return false

  const ownedBusinesses = await db.business.findMany({
    where: { id: { in: owned } },
    select: { id: true, tenantId: true, tenant: { select: { portfolioId: true } } },
  })
  const tenantIds = unique(ownedBusinesses.map((business) => business.tenantId))
  const portfolioIds = unique(ownedBusinesses.map((business) => business.tenant?.portfolioId))
  if (tenantIds.length === 0) return false

  const memberships = await db.membership.findMany({
    where: { personId, status: { in: LIVE_ACCESS_STATUSES } },
    select: { tenantId: true, businessId: true, scopeType: true, role: true, status: true, expiresAt: true },
  })

  const governs = memberships.some((membership) =>
    membership.status === 'ACTIVE' &&
    !isExpired(membership, now) &&
    ownsBusiness(viewer, membership.businessId))
  if (!governs) return false

  if (memberships.some((membership) => !tenantIds.includes(membership.tenantId))) return false

  const ownsBeyondCaller = memberships.some((membership) =>
    membership.role === 'OWNER' &&
    (isTenantWide(membership)
      ? !ownsTenant(viewer, membership.tenantId)
      : !ownsBusiness(viewer, membership.businessId)))
  if (ownsBeyondCaller) return false

  const [platformGrant, foreignRole, foreignWorkspace] = await Promise.all([
    db.platformGrant.findFirst({ where: { personId, status: 'ACTIVE' }, select: { id: true } }),
    db.roleBinding.findFirst({
      where: { personId, status: { in: LIVE_ACCESS_STATUSES }, tenantId: { notIn: tenantIds } },
      select: { id: true },
    }),
    db.workspaceMembership.findFirst({
      where: { personId, status: 'ACTIVE', portfolioId: { notIn: portfolioIds } },
      select: { id: true },
    }),
  ])
  return !platformGrant && !foreignRole && !foreignWorkspace
}
