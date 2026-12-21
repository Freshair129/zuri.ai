import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import {
  addProjectTeamMember,
  changeProjectTeamRole,
  removeProjectTeamMember,
  listProjectTeam,
} from '@/modules/project-manager/application/project-team-service'

// @req FR-036 — project Team mutations are authorized per Business.
// @spec SEC-001, SEC-008, BR-001,
//   .brain/reviews/pm-triage-2026-08-17.md §S1
// @tested tests/unit/fr036-team-authorization.test.js
//
// The hole this pins: `POST /api/projects/{id}/team` resolved no viewer and the
// service took `role` straight from the request body, so anyone reaching the
// endpoint could mint an **OWNER** Membership for any person in any Business
// that owned a project — and `resolveViewer` builds `ownedBusinessIds` from
// exactly those rows. It was a one-request path to business-owner authority,
// strictly worse than the FR-038 self-promotion hole closed the same morning,
// which at least required already being a global OWNER.
//
// Real database and the real resolver: a mocked viewer cannot show that the
// grant it produces is the grant the resolver would emit.

const tag = () => randomUUID().slice(0, 8)

async function world() {
  const t = tag()
  const tenantId = randomUUID()
  await prisma.tenant.create({
    data: {
      id: tenantId, code: `TEN-${t}`, name: 'Tenant',
      portfolio: { create: { id: randomUUID(), code: `PF-${t}`, name: 'PF' } },
    },
  })
  const target = await prisma.business.create({
    data: { id: randomUUID(), tenantId, code: `BUS-TGT-${t}`, name: 'Target' },
  })
  const other = await prisma.business.create({
    data: { id: randomUUID(), tenantId, code: `BUS-OTH-${t}`, name: 'Other' },
  })
  const workspace = await prisma.workspace.create({
    data: { id: randomUUID(), code: `WS-${t}`, name: 'WS', scopeType: 'BUSINESS', businessId: target.id, tenantId },
  })
  const project = await prisma.project.create({
    data: { id: randomUUID(), code: `PRJ-${t}`, name: 'Project', workspaceId: workspace.id, businessId: target.id },
  })
  const outsider = await prisma.person.create({
    data: { id: randomUUID(), code: `PER-OUT-${t}`, displayName: 'Outsider', email: `out-${t}@secret.example` },
  })
  const victim = await prisma.person.create({
    data: { id: randomUUID(), code: `PER-VIC-${t}`, displayName: 'Victim', email: `vic-${t}@secret.example` },
  })
  // The attacker owns a DIFFERENT Business in the same tenant: the shape that
  // defeats "global OWNER label plus the Business is visible".
  await prisma.membership.create({
    data: { id: randomUUID(), tenantId, businessId: other.id, personId: outsider.id, role: 'OWNER', domainKeysJson: '[]' },
  })
  const attacker = await resolveViewer({ principalId: outsider.id, db: prisma })
  return { tenantId, target, other, project, victim, outsider, attacker }
}

describe('the escalation this closes', () => {
  it('refuses to mint a Membership with no viewer at all', async () => {
    const w = await world()
    await expect(
      addProjectTeamMember(w.project.id, { personId: w.victim.id, role: 'OWNER' }, { db: prisma }),
    ).rejects.toThrow()
  })

  it('refuses an OWNER of a different Business in the same tenant', async () => {
    const w = await world()
    expect(w.attacker.role).toBe('OWNER') // the global label is genuinely OWNER
    expect(w.attacker.ownedBusinessIds).not.toContain(w.target.id)

    await expect(
      addProjectTeamMember(w.project.id, { personId: w.victim.id, role: 'OWNER' }, { db: prisma, viewer: w.attacker }),
    ).rejects.toThrow()
  })

  it('writes nothing when it refuses', async () => {
    const w = await world()
    await addProjectTeamMember(w.project.id, { personId: w.victim.id, role: 'OWNER' }, { db: prisma, viewer: w.attacker })
      .catch(() => {})
    const created = await prisma.membership.findFirst({ where: { personId: w.victim.id, businessId: w.target.id } })
    expect(created).toBeNull()
  })

  it('refuses a role change and a removal from the same attacker', async () => {
    const w = await world()
    const seat = await prisma.membership.create({
      data: { id: randomUUID(), tenantId: w.tenantId, businessId: w.target.id, personId: w.victim.id, role: 'MEMBER', domainKeysJson: '[]' },
    })
    await expect(
      changeProjectTeamRole(w.project.id, { membershipId: seat.id, role: 'OWNER' }, { db: prisma, viewer: w.attacker }),
    ).rejects.toThrow()
    await expect(
      removeProjectTeamMember(w.project.id, { membershipId: seat.id }, { db: prisma, viewer: w.attacker }),
    ).rejects.toThrow()
    const still = await prisma.membership.findUnique({ where: { id: seat.id } })
    expect(still.role).toBe('MEMBER')
  })
})

describe('the legitimate owner is unaffected', () => {
  it('adds and removes within a Business it owns, and no longer promotes from here', async () => {
    const w = await world()
    const boss = await prisma.person.create({
      data: { id: randomUUID(), code: `PER-BOSS-${tag()}`, displayName: 'Boss' },
    })
    await prisma.membership.create({
      data: { id: randomUUID(), tenantId: w.tenantId, businessId: w.target.id, personId: boss.id, role: 'OWNER', domainKeysJson: '[]' },
    })
    const owner = await resolveViewer({ principalId: boss.id, db: prisma })
    expect(owner.ownedBusinessIds).toContain(w.target.id)
    // The person being added already belongs with this Tenant — here through
    // the Workspace (Portfolio) they were invited into. A Person with no such
    // standing is refused as if absent
    // (tests/integration/tenant-relationship-boundary.test.js).
    const { portfolioId } = await prisma.tenant.findUnique({ where: { id: w.tenantId }, select: { portfolioId: true } })
    await prisma.workspaceMembership.create({
      data: { portfolioId, personId: w.victim.id, role: 'MEMBER', status: 'ACTIVE' },
    })

    // @req FR-191 — `role` is gone from this screen's input (ADR-077 D8). It
    // could previously pass OWNER straight through `zMembershipRole` into
    // `membership.create`, minting a Business owner recorded as
    // PROJECT/TEAM_MEMBER_ADDED — the identity charter's "promotion is a
    // separate, separately audited act" being false through a second door.
    const added = await addProjectTeamMember(w.project.id, { personId: w.victim.id }, { db: prisma, viewer: owner })
    expect(added.role).toBe('MEMBER')

    // Promotion is refused here rather than silently ignored, so a caller
    // learns where the control moved.
    await expect(
      changeProjectTeamRole(w.project.id, { membershipId: added.id, role: 'OWNER' }, { db: prisma, viewer: owner }),
    ).rejects.toMatchObject({ status: 409, message: 'ROLE_CHANGE_MOVED_TO_PERMISSIONS' })

    // @req FR-191 — removal revokes, never deletes. The hard delete this
    // replaces destroyed the evidence the grant had existed and left the audit
    // event's entityId pointing at a row that was gone.
    await removeProjectTeamMember(w.project.id, { membershipId: added.id }, { db: prisma, viewer: owner })
    const after = await prisma.membership.findUnique({ where: { id: added.id } })
    expect(after).not.toBeNull()
    expect(after.status).toBe('REVOKED')
    expect(after.revokedByPersonId).toBe(boss.id)
    // And it no longer grants: the resolver is the proof, not the row.
    const stripped = await resolveViewer({ principalId: w.victim.id, db: prisma })
    expect(stripped.visibleBusinessIds).not.toContain(w.target.id)
  })
})

describe('the team list stops handing out every Person in the database', () => {
  it('offers only people inside the project tenant', async () => {
    const w = await world()
    // A person in a completely unrelated tenant.
    const farTenantId = randomUUID()
    const t = tag()
    await prisma.tenant.create({
      data: {
        id: farTenantId, code: `TEN-FAR-${t}`, name: 'Far',
        portfolio: { create: { id: randomUUID(), code: `PF-FAR-${t}`, name: 'PF' } },
      },
    })
    const farBusiness = await prisma.business.create({
      data: { id: randomUUID(), tenantId: farTenantId, code: `BUS-FAR-${t}`, name: 'Far' },
    })
    const stranger = await prisma.person.create({
      data: { id: randomUUID(), code: `PER-FAR-${t}`, displayName: 'Stranger', email: `far-${t}@secret.example` },
    })
    await prisma.membership.create({
      data: { id: randomUUID(), tenantId: farTenantId, businessId: farBusiness.id, personId: stranger.id, role: 'MEMBER', domainKeysJson: '[]' },
    })

    const boss = await prisma.person.create({ data: { id: randomUUID(), code: `PER-B2-${tag()}`, displayName: 'Boss2' } })
    await prisma.membership.create({
      data: { id: randomUUID(), tenantId: w.tenantId, businessId: w.target.id, personId: boss.id, role: 'OWNER', domainKeysJson: '[]' },
    })
    const owner = await resolveViewer({ principalId: boss.id, db: prisma })

    const team = await listProjectTeam(w.project.id, { db: prisma, viewer: owner })
    const offered = team.availablePeople.map((p) => p.id)
    expect(offered).not.toContain(stranger.id)
  })

  it('offers no email address, because the picker never shows one', () => {
    // FR-062/SDD-035, applied to the surface next door: a response carries no
    // field its surface displays. The picker renders `displayName · code`, so an
    // address for every Person in the tenant was contact data handed to anyone
    // who could open a Team tab. Scoping the query to the tenant (above) reduced
    // who was exposed; it did not make the field displayed.
    //
    // Asserted against the SELECT rather than a fixture, so seeding a Person
    // without an email can never make this pass by accident.
    const source = readFileSync('src/modules/project-manager/application/project-team-service.js', 'utf8')
    const picker = source.slice(source.indexOf('db.person.findMany'))
    expect(picker.slice(0, picker.indexOf('}),'))).not.toContain('email')
  })

  it('tells the screen who may manage the team, and hands a MEMBER no picker list', async () => {
    // Found in the 2026-12-21 invite rehearsal: a MEMBER saw the role picker and the
    // add form and met a 404 on every click, and the response carried every
    // tenant Person's name and code for a control they could not use.
    const w = await world()
    const boss = await prisma.person.create({ data: { id: randomUUID(), code: `PER-B4-${tag()}`, displayName: 'Boss4' } })
    await prisma.membership.create({
      data: { id: randomUUID(), tenantId: w.tenantId, businessId: w.target.id, personId: boss.id, role: 'OWNER', domainKeysJson: '[]' },
    })
    const staff = await prisma.person.create({ data: { id: randomUUID(), code: `PER-S4-${tag()}`, displayName: 'Staff4' } })
    await prisma.membership.create({
      data: { id: randomUUID(), tenantId: w.tenantId, businessId: w.target.id, personId: staff.id, role: 'MEMBER', domainKeysJson: JSON.stringify(['PROJECT']) },
    })
    const owner = await resolveViewer({ principalId: boss.id, db: prisma })
    const member = await resolveViewer({ principalId: staff.id, db: prisma })

    const asOwner = await listProjectTeam(w.project.id, { db: prisma, viewer: owner })
    expect(asOwner.canManage).toBe(true)
    expect(asOwner.availablePeople.length).toBeGreaterThan(0)

    const asMember = await listProjectTeam(w.project.id, { db: prisma, viewer: member })
    expect(asMember.canManage).toBe(false)
    expect(asMember.availablePeople).toEqual([])
    expect(asMember.members.length).toBe(asOwner.members.length) // still sees the roster
  })

  it('still returns email for people already on the team, which the roster does show', async () => {
    const w = await world()
    const boss = await prisma.person.create({
      data: { id: randomUUID(), code: `PER-B3-${tag()}`, displayName: 'Boss3', email: 'boss3@example.test' },
    })
    await prisma.membership.create({
      data: { id: randomUUID(), tenantId: w.tenantId, businessId: w.target.id, personId: boss.id, role: 'OWNER', domainKeysJson: '[]' },
    })
    const owner = await resolveViewer({ principalId: boss.id, db: prisma })
    const team = await listProjectTeam(w.project.id, { db: prisma, viewer: owner })
    const row = team.members.find((m) => m.personId === boss.id)
    expect(row.person.email).toBe('boss3@example.test')
  })
})
