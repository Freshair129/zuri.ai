import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { makeViewer } from '../factories/viewer'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { resolveAuthorizationContext } from '@/modules/identity/authorization-context'
import { updateUserPermissions } from '@/modules/identity/profile-permission-service'
import { listProjectTeam } from '@/modules/project-manager/application/project-team-service'

// @req FR-038, FR-191 — what a non-active Membership actually gives, and what
//   the permission write does when it is aimed at one (it refuses). The roster
//   says "no access" on such a row; this is the evidence that it is true.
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

  it('the project Team tab read states which listed rows give no access', async () => {
    const expected = []
    for (const [tag, data] of [['ACTIVE', { status: 'ACTIVE' }], ...CASES]) {
      const { membership } = await grant(`T-${tag}`, data)
      expected.push([membership.id, tag])
    }
    const workspace = await prisma.workspace.create({ data: { code: `WS-I${suffix}`, name: 'W', scopeType: 'BUSINESS', tenantId: tenant.id, businessId: business.id } })
    const project = await prisma.project.create({ data: { code: `PRJ-I${suffix}`, name: 'P', workspaceId: workspace.id, businessId: business.id } })
    const team = await listProjectTeam(project.id, { viewer: await ownerViewer() })
    const states = new Map(team.members.map((member) => [member.id, member.accessState]))
    expect(expected.map(([id]) => [id, states.get(id)])).toEqual(expected)
  })

  it.each(CASES)('%s: a permission update is refused and writes nothing', async (tag, data) => {
    const { person, membership } = await grant(`U-${tag}`, { ...data, role: 'MEMBER' })
    await expect(updateUserPermissions({ membershipId: membership.id, role: 'OWNER', domainKeys: [] }, { resolve: ownerViewer }))
      .rejects.toMatchObject({ status: 409, message: 'MEMBERSHIP_NOT_ACTIVE' })
    const stored = await prisma.membership.findUnique({ where: { id: membership.id } })
    expect(stored).toMatchObject({ role: 'MEMBER', domainKeysJson: '["projects"]', status: membership.status, expiresAt: membership.expiresAt })
    expect(await prisma.auditEvent.count({ where: { entityId: membership.id, action: 'PERMISSIONS_UPDATED' } })).toBe(0)
    await expectNoAccess(person.id)
  })
})
