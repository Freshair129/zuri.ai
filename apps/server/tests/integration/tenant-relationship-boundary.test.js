// @req FR-038, FR-036 — a Membership is granted only to a Person who already
//   has an established relationship with the Business's Tenant; anyone else is
//   refused exactly as an unregistered identifier is.
// @req FR-104 — an owner mints a password reset only for a Person whose whole
//   standing lies inside the scope that owner governs.
// @spec SEC-001, SEC-003, BR-001, BR-016
// @tested tests/integration/tenant-relationship-boundary.test.js
//
// Real database, real services, real route handler for the attach form — only
// the session seam is doubled. Two founders sign up independently and never
// meet, which is the situation public signup creates and the one a fixture
// built from a single shared Portfolio cannot express. Every relationship in
// this file is made the way a person makes it: a Workspace is created through
// onboarding, an invitation is minted and accepted, a Business is provisioned
// through the self-service path.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'

import prisma from '@/lib/db'
import { makeOperatorViewer, makeViewer } from '../factories/viewer'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { createOnboardingWorkspace } from '@/modules/identity/onboarding-service'
import {
  acceptWorkspaceInvite,
  mintWorkspaceInvite,
  removeWorkspaceMembership,
} from '@/modules/identity/workspace-membership-service'
import { mintPasswordReset } from '@/modules/identity/auth-service'
import { createBusiness, createBusinessInGroup } from '@/modules/project-manager/application/scope-service'
import { addProjectTeamMember } from '@/modules/project-manager/application/project-team-service'

const { resolveRequestViewer } = vi.hoisted(() => ({ resolveRequestViewer: vi.fn() }))
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer }))

const { POST } = await import('@/app/api/platform/users/memberships/route')

const tag = () => randomUUID().slice(0, 8)
const RESET_REFUSAL = 'Minting a password reset requires owner authority over a Business this person belongs to'

/** A registered account with a completed profile — what signup plus onboarding leaves behind. */
const signUp = (label) => prisma.person.create({
  data: {
    id: randomUUID(),
    code: `PER-${label}-${tag()}`.toUpperCase(),
    displayName: `Person ${label}`,
    email: `${label}-${tag()}@example.test`,
    profileCompletedAt: new Date(),
  },
})

/** The viewer the resolver emits for this Person right now, through the factory's invariants. */
const viewerOf = async (person) => makeViewer(await resolveViewer({ principalId: person.id, db: prisma }))

const attach = async (viewer, body) => {
  resolveRequestViewer.mockResolvedValue(viewer)
  const res = await POST(new Request('http://local/api/platform/users/memberships', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: res.status, body: await res.json() }
}

/** Sign up, create a Workspace, provision a Business in it: the whole founder path. */
async function foundTenant(label) {
  const founder = await signUp(label)
  const workspace = await createOnboardingWorkspace({ personId: founder.id, name: `Workspace ${label} ${tag()}` })
  const made = await createBusinessInGroup(
    { name: `Business ${label} ${tag()}`, portfolioId: workspace.portfolioId },
    { viewer: await viewerOf(founder) },
  )
  return {
    founder,
    portfolioId: workspace.portfolioId,
    tenant: made.tenant,
    business: made.business,
    workspace: made.workspace,
    viewer: () => viewerOf(founder),
  }
}

/** The consent step: the Workspace owner mints an invitation and the Person accepts it. */
async function inviteAndAccept(tenant, person) {
  const invite = await mintWorkspaceInvite({ viewer: await tenant.viewer(), portfolioId: tenant.portfolioId, role: 'MEMBER' })
  return acceptWorkspaceInvite({ token: invite.inviteToken, personId: person.id })
}

/** Invited, accepted, and then attached by the owner — the legitimate flow end to end. */
async function staffOf(tenant, label) {
  const person = await signUp(label)
  await inviteAndAccept(tenant, person)
  const added = await attach(await tenant.viewer(), { businessId: tenant.business.id, identifier: person.email })
  expect(added.status).toBe(200)
  return person
}

let a, b
beforeAll(async () => {
  a = await foundTenant('alpha')
  b = await foundTenant('beta')
})

describe('the two founders are unrelated', () => {
  it('places each Tenant in its own Portfolio, owned only by its founder', async () => {
    expect(a.portfolioId).not.toBe(b.portfolioId)
    expect(a.tenant.portfolioId).toBe(a.portfolioId)
    expect(b.tenant.portfolioId).toBe(b.portfolioId)
    expect((await a.viewer()).visibleBusinessIds).toEqual([a.business.id])
    expect((await b.viewer()).visibleBusinessIds).toEqual([b.business.id])
  })
})

describe('attaching a Person to a Business (FR-038)', () => {
  it('answers a registered Person with no relationship exactly as an unregistered identifier', async () => {
    const outsider = await signUp('outsider')
    const viewer = await a.viewer()
    const before = await prisma.membership.count()

    const unknown = await attach(viewer, { businessId: a.business.id, identifier: `nobody-${tag()}@nowhere.invalid` })
    const byEmail = await attach(viewer, { businessId: a.business.id, identifier: outsider.email })
    const byCode = await attach(viewer, { businessId: a.business.id, identifier: outsider.code })

    expect(unknown).toEqual({ status: 404, body: { error: 'PERSON_NOT_FOUND' } })
    expect(byEmail).toEqual(unknown)
    expect(byCode).toEqual(unknown)
    expect(await prisma.membership.count()).toBe(before)
    expect(await prisma.membership.count({ where: { personId: outsider.id } })).toBe(0)
    expect(await prisma.auditEvent.count({ where: { entityType: 'MEMBERSHIP', action: 'MEMBERSHIP_ADDED', actorId: a.founder.id } })).toBe(0)
  })

  it('answers the same for a Person who belongs only to another Tenant, and for that Tenant\'s owner', async () => {
    const theirStaff = await staffOf(b, 'betastaff')
    const viewer = await a.viewer()
    const unknown = await attach(viewer, { businessId: a.business.id, identifier: `nobody-${tag()}@nowhere.invalid` })

    for (const person of [theirStaff, b.founder]) {
      expect(await attach(viewer, { businessId: a.business.id, identifier: person.email })).toEqual(unknown)
      expect(await attach(viewer, { businessId: a.business.id, identifier: person.code })).toEqual(unknown)
      expect(await prisma.membership.count({ where: { personId: person.id, tenantId: a.tenant.id } })).toBe(0)
    }
    // Nothing about the other Tenant's people changed.
    expect((await viewerOf(theirStaff)).visibleBusinessIds).toEqual([b.business.id])
    expect((await b.viewer()).visibleBusinessIds).toEqual([b.business.id])
  })

  it('does not count an invitation accepted into somebody else\'s Workspace', async () => {
    const person = await signUp('elsewhere')
    await inviteAndAccept(b, person)
    const res = await attach(await a.viewer(), { businessId: a.business.id, identifier: person.email })
    expect(res).toEqual({ status: 404, body: { error: 'PERSON_NOT_FOUND' } })
  })

  it('attaches a Person who accepted an invitation into the Tenant\'s own Workspace', async () => {
    const teammate = await signUp('teammate')
    const viewer = await a.viewer()
    // Before they accept, they are a stranger like any other.
    expect((await attach(viewer, { businessId: a.business.id, identifier: teammate.email })).status).toBe(404)

    await inviteAndAccept(a, teammate)
    const res = await attach(viewer, { businessId: a.business.id, identifier: teammate.email, domainKeys: ['projects'] })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ role: 'MEMBER', status: 'ACTIVE', manageable: true, domainKeys: ['projects'] })
    expect(res.body.person.id).toBe(teammate.id)

    const granted = await viewerOf(teammate)
    expect(granted.role).toBe('MEMBER')
    expect(granted.visibleBusinessIds).toEqual([a.business.id])
    expect(granted.ownedBusinessIds).toEqual([])
  })

  it('withdraws that standing when the Workspace membership is removed', async () => {
    const person = await signUp('removed')
    await inviteAndAccept(a, person)
    await removeWorkspaceMembership({ viewer: await a.viewer(), portfolioId: a.portfolioId, personId: person.id })
    const res = await attach(await a.viewer(), { businessId: a.business.id, identifier: person.email })
    expect(res).toEqual({ status: 404, body: { error: 'PERSON_NOT_FOUND' } })
  })

  it('accepts an ACTIVE Membership elsewhere in the same Tenant as the relationship', async () => {
    const colleague = await staffOf(a, 'colleague')
    // The Workspace membership goes; the Membership on the first Business stays.
    await removeWorkspaceMembership({ viewer: await a.viewer(), portfolioId: a.portfolioId, personId: colleague.id })
    const second = await createBusiness(
      { tenantId: a.tenant.id, name: `Second ${tag()}`, code: `BUS-SECOND-${tag()}`.toUpperCase() },
      { viewer: await a.viewer() },
    )

    const res = await attach(await a.viewer(), { businessId: second.id, identifier: colleague.code })
    expect(res.status).toBe(200)
    expect((await viewerOf(colleague)).visibleBusinessIds.sort()).toEqual([a.business.id, second.id].sort())
  })

  it('still answers 409 for a Person already on this Business\'s roster', async () => {
    const person = await staffOf(a, 'twice')
    const res = await attach(await a.viewer(), { businessId: a.business.id, identifier: person.email })
    expect(res).toEqual({ status: 409, body: { error: 'MEMBERSHIP_ALREADY_EXISTS' } })
    expect(await prisma.membership.count({ where: { personId: person.id, businessId: a.business.id } })).toBe(1)
  })
})

describe('adding a Person from the project team screen (FR-036)', () => {
  it('applies the same rule, so a Person id from another Tenant answers as an unknown one', async () => {
    const project = await prisma.project.create({
      data: { id: randomUUID(), code: `PRJ-${tag()}`.toUpperCase(), name: 'Alpha project', workspaceId: a.workspace.id, businessId: a.business.id },
    })
    const outsider = await signUp('teamoutsider')
    const viewer = await a.viewer()

    const refusal = (personId) => addProjectTeamMember(project.id, { personId }, { db: prisma, viewer })
      .then(() => null, (error) => ({ message: error.message, status: error.status }))
    const unknown = await refusal(randomUUID())
    expect(unknown).toEqual({ message: 'Person not found', status: undefined })
    expect(await refusal(outsider.id)).toEqual(unknown)
    expect(await refusal(b.founder.id)).toEqual(unknown)
    expect(await prisma.membership.count({ where: { personId: { in: [outsider.id, b.founder.id] }, tenantId: a.tenant.id } })).toBe(0)

    const teammate = await signUp('teamjoin')
    await inviteAndAccept(a, teammate)
    const added = await addProjectTeamMember(project.id, { personId: teammate.id }, { db: prisma, viewer })
    expect(added).toMatchObject({ personId: teammate.id, businessId: a.business.id, role: 'MEMBER', status: 'ACTIVE' })
  })
})

describe('minting a password reset (FR-104)', () => {
  const mint = async (viewer, person) => mintPasswordReset({ targetPersonId: person.id, viewer })
    .then((result) => ({ ok: true, result }), (error) => ({ ok: false, status: error.status, message: error.message }))
  const REFUSED = { ok: false, status: 403, message: RESET_REFUSAL }
  const tokensFor = (person) => prisma.passwordResetToken.count({ where: { personId: person.id } })

  it('lets an owner mint for a plain member confined to their own Tenant', async () => {
    const staff = await staffOf(a, 'plain')
    const minted = await mint(await a.viewer(), staff)
    expect(minted.ok).toBe(true)
    expect(minted.result).toMatchObject({ personId: staff.id, personCode: staff.code })
    expect(minted.result.resetToken).toMatch(/^[a-f0-9]{64}$/)
    expect(await tokensFor(staff)).toBe(1)
  })

  it('refuses a Person who holds no ACTIVE Membership on a Business the caller owns', async () => {
    const outsider = await signUp('resetoutsider')
    const invitedOnly = await signUp('invitedonly')
    await inviteAndAccept(a, invitedOnly)
    const suspended = await staffOf(a, 'suspended')
    await prisma.membership.updateMany({
      where: { personId: suspended.id, businessId: a.business.id },
      data: { status: 'SUSPENDED', suspendedAt: new Date() },
    })

    const viewer = await a.viewer()
    for (const person of [outsider, invitedOnly, suspended]) {
      expect(await mint(viewer, person)).toEqual(REFUSED)
      expect(await tokensFor(person)).toBe(0)
    }
  })

  it('refuses a member who also holds an ACTIVE Membership in another Tenant', async () => {
    // One person, invited by both founders and attached by both: each founder
    // governs one of their Memberships, and neither governs the account.
    const shared = await signUp('shared')
    await inviteAndAccept(a, shared)
    await inviteAndAccept(b, shared)
    expect((await attach(await a.viewer(), { businessId: a.business.id, identifier: shared.email })).status).toBe(200)
    expect((await attach(await b.viewer(), { businessId: b.business.id, identifier: shared.email })).status).toBe(200)

    expect(await mint(await a.viewer(), shared)).toEqual(REFUSED)
    expect(await mint(await b.viewer(), shared)).toEqual(REFUSED)
    expect(await tokensFor(shared)).toBe(0)
  })

  it('refuses the owner of another Tenant, even once they are a member here', async () => {
    // The other founder accepts an invitation and is attached as a MEMBER — a
    // real relationship, and still not authority over their account.
    await inviteAndAccept(a, b.founder)
    expect((await attach(await a.viewer(), { businessId: a.business.id, identifier: b.founder.email })).status).toBe(200)

    expect(await mint(await a.viewer(), b.founder)).toEqual(REFUSED)
    expect(await tokensFor(b.founder)).toBe(0)
  })

  it('refuses an installation operator who is a member here', async () => {
    const operatorPerson = await staffOf(a, 'operator')
    await prisma.platformGrant.create({
      data: { personId: operatorPerson.id, capability: 'OPERATOR', status: 'ACTIVE', standing: true },
    })
    expect(await mint(await a.viewer(), operatorPerson)).toEqual(REFUSED)
    expect(await tokensFor(operatorPerson)).toBe(0)
  })

  it('refuses a member who owns a Workspace of their own elsewhere', async () => {
    const independent = await staffOf(a, 'independent')
    await createOnboardingWorkspace({ personId: independent.id, name: `Own workspace ${tag()}` })
    expect(await mint(await a.viewer(), independent)).toEqual(REFUSED)
  })

  it('answers every refusal identically to an owner with no authority at all', async () => {
    const staff = await staffOf(a, 'notyours')
    // The other founder has no relationship to this Person whatsoever.
    expect(await mint(await b.viewer(), staff)).toEqual(REFUSED)
    expect(await tokensFor(staff)).toBe(0)
  })

  it('leaves the installation operator able to mint for anyone', async () => {
    const operator = makeOperatorViewer({ visibleBusinessIds: [], ownedBusinessIds: [] })
    const outsider = await signUp('anyone')
    for (const person of [outsider, b.founder, a.founder]) {
      const minted = await mint(operator, person)
      expect(minted.ok).toBe(true)
      expect(minted.result.personId).toBe(person.id)
    }
  })
})
