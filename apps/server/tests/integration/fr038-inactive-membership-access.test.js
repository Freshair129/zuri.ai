import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { makeViewer } from '../factories/viewer'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { resolveAuthorizationContext } from '@/modules/identity/authorization-context'
import { updateUserPermissions } from '@/modules/identity/profile-permission-service'

// @req FR-038, FR-191 — what a non-active Membership actually gives, and what
//   the permission write does when it is aimed at one. The roster says
//   "no access" on such a row; this is the evidence that the statement is true.
// @spec ADR-077 D2, BR-033, SEC-003
// @tested tests/integration/fr038-inactive-membership-access.test.js

const suffix = randomUUID().slice(0, 6)
let tenant, business, owner

const CASES = [
  ['PENDING', { status: 'PENDING' }],
  ['SUSPENDED', { status: 'SUSPENDED', suspendedAt: new Date() }],
  ['REVOKED', { status: 'REVOKED', revokedAt: new Date() }],
  ['EXPIRED', { status: 'ACTIVE', expiresAt: new Date(Date.now() - 60_000) }],
]

beforeAll(async () => {
  const portfolio = await prisma.portfolio.create({ data: { code: `PF-I${suffix}`, name: 'Inactive' } })
  tenant = await prisma.tenant.create({ data: { code: `TNT-I${suffix}`, name: 'Inactive', portfolioId: portfolio.id } })
  business = await prisma.business.create({ data: { code: `BUS-I${suffix}`, name: 'I', tenantId: tenant.id } })
  owner = await prisma.person.create({ data: { code: `PSN-IO${suffix}`, displayName: 'Owner' } })
})

const ownerViewer = async () => makeViewer({
  principal: { id: owner.id, code: owner.code, displayName: owner.displayName },
  visibleBusinessIds: [business.id],
  ownedBusinessIds: [business.id],
})

async function grant(tag, data) {
  const person = await prisma.person.create({ data: { code: `PSN-I${tag}-${suffix}`, displayName: tag } })
  const membership = await prisma.membership.create({
    data: { personId: person.id, tenantId: tenant.id, businessId: business.id, scopeType: 'BUSINESS', role: 'OWNER', domainKeysJson: '["projects"]', ...data },
  })
  return { person, membership }
}

async function expectNoAccess(personId) {
  const viewer = await resolveViewer({ principalId: personId })
  expect(viewer.visibleBusinessIds).toEqual([])
  expect(viewer.ownedBusinessIds).toEqual([])
  expect(viewer.ownedTenantIds).toEqual([])
  expect(viewer.visibleDomains).toEqual([])
  const context = await resolveAuthorizationContext({ personId, tenantId: tenant.id, businessId: business.id })
  expect(context.decision.allowed).toBe(false)
}

describe('a Membership that is not active', () => {
  // The control: without it every refusal below could be a broken probe.
  it('ACTIVE is what gives access, by the same two readers', async () => {
    const { person } = await grant('CTRL', { status: 'ACTIVE' })
    const viewer = await resolveViewer({ principalId: person.id })
    expect(viewer.ownedBusinessIds).toEqual([business.id])
    const context = await resolveAuthorizationContext({ personId: person.id, tenantId: tenant.id, businessId: business.id })
    expect(context.decision.allowed).toBe(true)
  })

  it.each(CASES)('%s gives no access, even as OWNER', async (tag, data) => {
    const { person } = await grant(`N-${tag}`, data)
    await expectNoAccess(person.id)
  })

  it.each(CASES)('%s: a permission update changes role and domains but not the state or the access', async (tag, data) => {
    const { person, membership } = await grant(`U-${tag}`, { ...data, role: 'MEMBER' })
    await updateUserPermissions({ membershipId: membership.id, role: 'OWNER', domainKeys: ['projects'] }, { resolve: ownerViewer })
    const stored = await prisma.membership.findUnique({ where: { id: membership.id } })
    expect(stored).toMatchObject({ role: 'OWNER', status: membership.status, expiresAt: membership.expiresAt, revokedAt: membership.revokedAt, suspendedAt: membership.suspendedAt })
    await expectNoAccess(person.id)
  })
})
