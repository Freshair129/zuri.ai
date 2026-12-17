// @req FR-074 — self-service provisioning creates a new Tenant, and places it
//   only in a Portfolio its founder owns. A Portfolio the founder does not own
//   answers exactly as one that does not exist, and there is no fall-back to
//   whichever Portfolio the installation happens to list first.
// @req FR-020, FR-066 — the two surfaces that provision: the Workspace Home
//   form, which names the founder's own Workspace, and Settings, which names
//   none.
// @spec SEC-001, BR-001, BR-016
// @tested tests/integration/fr074-portfolio-placement.test.js
//
// Real database, real services, real route handlers; only the session seam is
// doubled. The first test runs against the file's empty database on purpose —
// it is the empty-installation bootstrap, and every later test depends on the
// installation no longer being empty.
import { describe, expect, it, vi } from 'vitest'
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
import { createBusinessInGroup } from '@/modules/project-manager/application/scope-service'

const { resolveRequestViewer } = vi.hoisted(() => ({ resolveRequestViewer: vi.fn() }))
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer }))

const { POST: SCOPE } = await import('@/app/api/scope/route')
const { POST: ONBOARDING_WORKSPACE } = await import('@/app/api/onboarding/workspaces/route')

const tag = () => randomUUID().slice(0, 8)

const signUp = (label) => prisma.person.create({
  data: {
    id: randomUUID(),
    code: `PER-${label}-${tag()}`.toUpperCase(),
    displayName: `Person ${label}`,
    email: `${label}-${tag()}@example.test`,
    profileCompletedAt: new Date(),
  },
})

const viewerOf = async (person) => makeViewer(await resolveViewer({ principalId: person.id, db: prisma }))

const call = async (handler, url, viewer, body) => {
  resolveRequestViewer.mockResolvedValue(viewer)
  const res = await handler(new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: res.status, body: await res.json() }
}
const provisionOverHttp = (viewer, data) =>
  call(SCOPE, 'http://local/api/scope', viewer, { entity: 'businessInGroup', data })

const refusalOf = (promise) => promise.then(() => null, (error) => ({ status: error.status, message: error.message }))
const scopeCounts = async () => ({
  portfolios: await prisma.portfolio.count(),
  tenants: await prisma.tenant.count(),
  businesses: await prisma.business.count(),
  memberships: await prisma.membership.count(),
})

// Shared across the file: the first founder and the Portfolio the bootstrap
// made for them. Later tests treat it as "somebody else's Portfolio".
let first

describe('the empty installation', () => {
  it('creates the first Portfolio for a founder who has none, and makes them its owner', async () => {
    expect(await prisma.portfolio.count()).toBe(0)
    const founder = await signUp('first')

    const made = await createBusinessInGroup({ name: 'First Business' }, { viewer: await viewerOf(founder) })

    expect(await prisma.portfolio.count()).toBe(1)
    expect(made.tenant.portfolioId).toBe(made.portfolio.id)
    expect(await prisma.workspaceMembership.findMany({ where: { portfolioId: made.portfolio.id } }))
      .toMatchObject([{ personId: founder.id, role: 'OWNER', status: 'ACTIVE' }])
    const viewer = await viewerOf(founder)
    expect(viewer.ownedTenantIds).toEqual([made.tenant.id])
    expect(viewer.ownedBusinessIds).toEqual([made.business.id])
    first = { founder, portfolioId: made.portfolio.id, tenant: made.tenant, business: made.business }
  })

  it('puts that founder\'s next Business in the same Portfolio without being told which', async () => {
    const made = await createBusinessInGroup({ name: 'Second Business' }, { viewer: await viewerOf(first.founder) })
    expect(made.portfolio.id).toBe(first.portfolioId)
    expect(made.tenant.id).not.toBe(first.tenant.id)
    expect(await prisma.portfolio.count()).toBe(1)
  })
})

describe('a founder who owns no Workspace', () => {
  it('is refused rather than placed in the installation\'s first Portfolio', async () => {
    const newcomer = await signUp('newcomer')
    const before = await scopeCounts()

    const refusal = await refusalOf(createBusinessInGroup({ name: 'Newcomer Business' }, { viewer: await viewerOf(newcomer) }))

    expect(refusal).toEqual({ status: 400, message: 'WORKSPACE_REQUIRED' })
    expect(await scopeCounts()).toEqual(before)
    expect(await prisma.tenant.count({ where: { portfolioId: first.portfolioId, name: 'Newcomer Business' } })).toBe(0)
    expect((await viewerOf(newcomer)).visibleBusinessIds).toEqual([])
  })

  it('cannot name another founder\'s Portfolio, which answers exactly as one that does not exist', async () => {
    const newcomer = await signUp('reacher')
    const viewer = await viewerOf(newcomer)
    const before = await scopeCounts()

    const missing = await refusalOf(createBusinessInGroup({ name: 'Reach', portfolioId: randomUUID() }, { viewer }))
    const foreign = await refusalOf(createBusinessInGroup({ name: 'Reach', portfolioId: first.portfolioId }, { viewer }))

    expect(missing).toEqual({ status: 404, message: 'Portfolio not found' })
    expect(foreign).toEqual(missing)
    expect(await scopeCounts()).toEqual(before)
    expect(await prisma.tenant.count({ where: { portfolioId: first.portfolioId } })).toBe(2)
  })

  it('answers the same over HTTP', async () => {
    const newcomer = await signUp('http')
    const viewer = await viewerOf(newcomer)
    const missing = await provisionOverHttp(viewer, { name: 'Reach', portfolioId: randomUUID() })
    const foreign = await provisionOverHttp(viewer, { name: 'Reach', portfolioId: first.portfolioId })
    expect(missing.status).toBe(404)
    expect(foreign).toEqual(missing)
    expect(await provisionOverHttp(viewer, { name: 'Reach' }))
      .toEqual({ status: 400, body: { error: 'WORKSPACE_REQUIRED' } })
  })
})

describe('a collaborator invited into somebody else\'s Workspace', () => {
  it.each(['MEMBER', 'ADMIN'])('cannot place a Tenant there as %s — collaboration is not ownership', async (role) => {
    const guest = await signUp(`guest${role}`)
    const invite = await mintWorkspaceInvite({ viewer: await viewerOf(first.founder), portfolioId: first.portfolioId, role })
    await acceptWorkspaceInvite({ token: invite.inviteToken, personId: guest.id })
    const viewer = await viewerOf(guest)
    const before = await scopeCounts()

    expect(await refusalOf(createBusinessInGroup({ name: 'Guest', portfolioId: first.portfolioId }, { viewer })))
      .toEqual({ status: 404, message: 'Portfolio not found' })
    expect(await refusalOf(createBusinessInGroup({ name: 'Guest' }, { viewer })))
      .toEqual({ status: 400, message: 'WORKSPACE_REQUIRED' })
    expect(await scopeCounts()).toEqual(before)
  })
})

describe('the Workspace Home path (FR-066 → FR-020)', () => {
  it('creates a Workspace, then a Business inside it, through the routes the page calls', async () => {
    const founder = await signUp('uipath')

    const workspace = await call(
      ONBOARDING_WORKSPACE, 'http://local/api/onboarding/workspaces', await viewerOf(founder), { name: `UI Workspace ${tag()}` },
    )
    expect(workspace.status).toBe(200)
    expect(workspace.body).toMatchObject({ role: 'OWNER' })
    expect(workspace.body.portfolioId).not.toBe(first.portfolioId)

    // The page always sends the caller's own Workspace id.
    const made = await provisionOverHttp(await viewerOf(founder), { name: 'UI Business', portfolioId: workspace.body.portfolioId })
    expect(made.status).toBe(200)
    expect(made.body.portfolio.id).toBe(workspace.body.portfolioId)
    expect(made.body.tenant.portfolioId).toBe(workspace.body.portfolioId)
    expect(made.body.workspace).toMatchObject({ scopeType: 'BUSINESS', businessId: made.body.business.id })

    const viewer = await viewerOf(founder)
    expect(viewer.ownedBusinessIds).toEqual([made.body.business.id])
    expect(viewer.ownedTenantIds).toEqual([made.body.tenant.id])
  })
})

describe('the Settings path, which names no Portfolio', () => {
  it('uses the founder\'s own Workspace when they own exactly one', async () => {
    const founder = await signUp('settings')
    const workspace = await createOnboardingWorkspace({ personId: founder.id, name: `Settings Workspace ${tag()}` })

    const made = await provisionOverHttp(await viewerOf(founder), { name: 'Settings Business' })
    expect(made.status).toBe(200)
    expect(made.body.portfolio.id).toBe(workspace.portfolioId)
  })

  it('asks which one when they own several, and accepts either by name', async () => {
    const founder = await signUp('several')
    const one = await createOnboardingWorkspace({ personId: founder.id, name: `One ${tag()}` })
    const two = await createOnboardingWorkspace({ personId: founder.id, name: `Two ${tag()}` })
    const before = await scopeCounts()

    expect(await provisionOverHttp(await viewerOf(founder), { name: 'Ambiguous' }))
      .toEqual({ status: 400, body: { error: 'PORTFOLIO_REQUIRED' } })
    expect(await scopeCounts()).toEqual(before)

    const made = await provisionOverHttp(await viewerOf(founder), { name: 'Chosen', portfolioId: two.portfolioId })
    expect(made.status).toBe(200)
    expect(made.body.portfolio.id).toBe(two.portfolioId)
    expect(made.body.portfolio.id).not.toBe(one.portfolioId)
  })

  it('stops counting a Workspace once its owner membership is no longer ACTIVE', async () => {
    const founder = await signUp('lapsed')
    const workspace = await createOnboardingWorkspace({ personId: founder.id, name: `Lapsed ${tag()}` })
    await prisma.workspaceMembership.updateMany({
      where: { portfolioId: workspace.portfolioId, personId: founder.id },
      data: { status: 'REMOVED' },
    })
    const viewer = await viewerOf(founder)
    expect(await refusalOf(createBusinessInGroup({ name: 'Lapsed', portfolioId: workspace.portfolioId }, { viewer })))
      .toEqual({ status: 404, message: 'Portfolio not found' })
    expect(await refusalOf(createBusinessInGroup({ name: 'Lapsed' }, { viewer })))
      .toEqual({ status: 400, message: 'WORKSPACE_REQUIRED' })
  })

  it('follows removal through the owner surface too', async () => {
    // A second owner row, written directly: an invitation can never mint OWNER
    // (AC-067.6), so this shape only arises from an owner-authorized change.
    const partner = await signUp('partner')
    await prisma.workspaceMembership.create({
      data: { portfolioId: first.portfolioId, personId: partner.id, role: 'OWNER', status: 'ACTIVE' },
    })
    const allowed = await createBusinessInGroup({ name: 'Partner Business' }, { viewer: await viewerOf(partner) })
    expect(allowed.portfolio.id).toBe(first.portfolioId)

    await removeWorkspaceMembership({ viewer: await viewerOf(first.founder), portfolioId: first.portfolioId, personId: partner.id })
    expect(await refusalOf(createBusinessInGroup({ name: 'After removal', portfolioId: first.portfolioId }, { viewer: await viewerOf(partner) })))
      .toEqual({ status: 404, message: 'Portfolio not found' })
  })
})

describe('the installation operator', () => {
  it('is unchanged: any Portfolio by id, and the first by code when none is named', async () => {
    const operatorPerson = await signUp('operator')
    const operator = makeOperatorViewer({
      visibleBusinessIds: [],
      ownedBusinessIds: [],
      principal: { id: operatorPerson.id, code: operatorPerson.code, displayName: operatorPerson.displayName },
    })
    const firstByCode = await prisma.portfolio.findFirst({ orderBy: { code: 'asc' } })
    const other = await prisma.portfolio.findFirst({ where: { id: { not: firstByCode.id } } })

    const named = await createBusinessInGroup({ name: 'Operator Named', portfolioId: other.id }, { viewer: operator })
    expect(named.portfolio.id).toBe(other.id)
    const unnamed = await createBusinessInGroup({ name: 'Operator Unnamed' }, { viewer: operator })
    expect(unnamed.portfolio.id).toBe(firstByCode.id)
    // The operator administers every Portfolio already; it is given no row.
    expect(await prisma.workspaceMembership.count({ where: { personId: operatorPerson.id } })).toBe(0)
  })
})
