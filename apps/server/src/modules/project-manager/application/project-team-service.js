// @req FR-036 — project-context membership list, business-scoped mutations, and assignee load.
// @spec SDD-015, BR-001, SEC-003, docs/features/FR-036-project-team.md
// @tested tests/unit/project-team-service.test.js
// @tested tests/integration/tenant-relationship-boundary.test.js
import prisma from '@/lib/db'
import { z } from 'zod'
import { zMembershipRole } from '@/lib/validation/enums'
import { ownsBusiness, seesBusiness } from '@/modules/identity/viewer-authority'
import { isExpired } from '@/modules/identity/resolve-viewer'
import { revokeMembership } from '@/modules/identity/membership-lifecycle-service'
import { grantBusinessMembership } from '@/modules/identity/membership-grant-service'
import { findPersonRelatedToTenant } from '@/modules/identity/tenant-relationship'
import { recordAudit } from './audit'

// @req FR-036 — team mutations are authorized per Business.
// @spec SEC-001, SEC-008, .brain/reviews/pm-triage-2026-08-17.md §S1
// @tested tests/unit/fr036-team-authorization.test.js
//
// These four functions write Membership rows, including the OWNER role that
// `resolveViewer` turns into `ownedBusinessIds`. Until 2026-08-17 the route in
// front of them resolved no viewer and took `role` from the request body, so a
// single unauthenticated POST minted business-owner authority. Both guards fail
// closed on a missing viewer: a caller that forgets to pass one is refused, not
// admitted.
function assertTeamWritable(businessId, viewer) {
  if (ownsBusiness(viewer, businessId)) return
  const error = new Error('Project team is outside your owned scope')
  error.status = 404
  throw error
}

function assertTeamReadable(businessId, viewer) {
  // Reading a team is weaker than changing it, but it still exposes people and
  // their roles, so it is not open either.
  if (seesBusiness(viewer, businessId) || ownsBusiness(viewer, businessId)) return
  const error = new Error('Project team is outside your visible scope')
  error.status = 404
  throw error
}

// @req FR-191 — no `role` field. This screen could previously pass `OWNER`
// straight through `zMembershipRole` into `membership.create`, minting a
// Business owner and recording it as PROJECT/TEAM_MEMBER_ADDED — a second
// door past the identity charter's rule that promotion is a separate,
// separately audited act. `assertTeamWritable` gated it on ownsBusiness so it
// was never an escalation; it was an invariant being false (ADR-077 D8).
const zAddMember = z.object({ personId: z.string().min(1) })
const zChangeRole = z.object({ membershipId: z.string().min(1), role: zMembershipRole })
const zRemoveMember = z.object({ membershipId: z.string().min(1) })

export function membershipScopeForWorkspace(workspace) {
  if (!workspace?.tenantId) throw new Error('Project workspace is missing tenant scope')
  return workspace.businessId
    ? { tenantId: workspace.tenantId, OR: [{ businessId: workspace.businessId }, { businessId: null }] }
    : { tenantId: workspace.tenantId }
}

function mutableMembershipWhere(workspace, membershipId) {
  if (!workspace.businessId) throw new Error('Group project team memberships are read-only')
  return { id: membershipId, tenantId: workspace.tenantId, businessId: workspace.businessId }
}

async function projectWorkspace(db, projectId) {
  const project = await db.project.findUnique({ where: { id: projectId }, include: { workspace: true } })
  if (!project || project.deletedAt) throw new Error('Project not found')
  // The direct Project owner is authoritative; the fallback keeps old test
  // doubles/read snapshots usable during the additive backfill.
  return {
    ...project.workspace,
    businessId: project.businessId === undefined ? project.workspace.businessId : project.businessId,
  }
}

export async function listProjectTeam(projectId, { db = prisma, viewer } = {}) {
  const workspace = await projectWorkspace(db, projectId)
  assertTeamReadable(workspace.businessId, viewer)
  const memberships = await db.membership.findMany({
    where: membershipScopeForWorkspace(workspace),
    orderBy: { createdAt: 'asc' },
    include: { person: { select: { id: true, code: true, displayName: true, email: true } } },
  })
  const teamPersonIds = new Set(memberships.map((membership) => membership.personId))
  // The same predicate the write paths assert (assertTeamWritable), computed once
  // so the screen can hide controls the server would refuse anyway.
  const canManage = Boolean(workspace.businessId && ownsBusiness(viewer, workspace.businessId))
  const [loads, people] = await Promise.all([
    Promise.all(
      memberships.map(async (membership) => ({
        membershipId: membership.id,
        activeWorkItems: await db.workItem.count({
          where: { deletedAt: null, assigneeRef: membership.personId, workstream: { projectId } },
        }),
      })),
    ),
    // Scoped to the project's tenant. This was an unfiltered `findMany`, so the
    // picker handed every Person in the database — name, code and email —
    // to anyone who could open any project's Team tab. Same shape as the FR-062
    // read leak (.brain/rca/2026-08-17-read-scope-outran-the-write-scope.md):
    // a read that was wider than anything it fronted.
    // No `email`: the picker renders `displayName · code` and nothing else, so
    // sending an address for every Person in the tenant hands out contact
    // details the surface never shows. Same rule as FR-062/SDD-035 — a response
    // carries no field its surface displays. `members` below keeps `email`
    // precisely because the roster line does render it.
    // Only an owner can add anybody, so only an owner is handed the picker list:
    // a MEMBER would otherwise read every tenant Person's name and code for a
    // control they cannot use.
    canManage
      ? db.person.findMany({
        where: { memberships: { some: { tenantId: workspace.tenantId } } },
        orderBy: { displayName: 'asc' },
        select: { id: true, code: true, displayName: true },
      })
      : Promise.resolve([]),
  ])
  const loadByMembershipId = new Map(loads.map((load) => [load.membershipId, load.activeWorkItems]))
  const now = Date.now()
  return {
    businessId: workspace.businessId,
    canManage,
    workspace: { id: workspace.id, businessId: workspace.businessId, tenantId: workspace.tenantId },
    members: memberships.map((membership) => ({
      ...membership,
      // @req FR-038 — a row stays listed after it stops giving access (it can
      // still hold assigned work), so the server says which rows those are.
      accessState: membership.status === 'ACTIVE' && isExpired(membership, now) ? 'EXPIRED' : membership.status,
      activeWorkItems: loadByMembershipId.get(membership.id) || 0,
      mutable: Boolean(workspace.businessId && membership.businessId === workspace.businessId),
    })),
    availablePeople: people.filter((person) => !teamPersonIds.has(person.id)),
  }
}

export async function addProjectTeamMember(projectId, input, { db = prisma, viewer } = {}) {
  const { personId, role } = zAddMember.parse(input)
  const workspace = await projectWorkspace(db, projectId)
  if (!workspace.businessId) throw new Error('Group project team memberships are read-only')
  assertTeamWritable(workspace.businessId, viewer)
  // @req FR-036 — the same rule the permissions surface applies (FR-038): the
  // Person must already be related to this Tenant. A Person id from another
  // Tenant answers exactly as one that does not exist, so this screen can
  // neither bind a stranger nor confirm that an id is registered. The picker
  // only ever offers people who already hold a Membership in the Tenant.
  const person = await findPersonRelatedToTenant({
    match: { id: personId },
    tenantId: workspace.tenantId,
    // Someone already on this Business keeps the "already in this project
    // scope" answer below, whatever the status of that row.
    rosterBusinessId: workspace.businessId,
    db,
  })
  if (!person) throw new Error('Person not found')
  const existing = await db.membership.findFirst({ where: { personId, ...membershipScopeForWorkspace(workspace) } })
  if (existing) throw new Error('Person is already in this project scope')

  // @req FR-191 — identity owns `Membership` (ADR-077 D8). This lane asks for a
  // grant instead of writing one, so the row lands with provenance and under the
  // MEMBERSHIP audit family rather than only under PROJECT. The PROJECT event
  // below stays as the cross-reference that says which screen asked.
  const membership = await grantBusinessMembership({
    personId,
    tenantId: workspace.tenantId,
    businessId: workspace.businessId,
    domainKeys: ['projects'],
    grantSource: 'ADMIN',
    reason: `project-team:${projectId}`,
    actorId: viewer?.principal?.id ?? null,
  }, { db })

  await recordAudit(db, { entityType: 'PROJECT', entityId: projectId, action: 'TEAM_MEMBER_ADDED', payload: { membershipId: membership.id, personId, role: membership.role } })
  return membership
}

export async function changeProjectTeamRole(projectId, input, { db = prisma, viewer } = {}) {
  const { membershipId, role } = zChangeRole.parse(input)
  const workspace = await projectWorkspace(db, projectId)
  assertTeamWritable(workspace.businessId, viewer)
  const membership = await db.membership.findFirst({ where: mutableMembershipWhere(workspace, membershipId) })
  if (!membership) throw new Error('Membership is not mutable in this project scope')
  // @req FR-191 — role changes belong to the permissions surface, which records
  // direction, reason and the last-owner guard. This screen keeps the refusal so
  // a caller learns where the control moved rather than silently succeeding.
  if (role !== membership.role) {
    const error = new Error('ROLE_CHANGE_MOVED_TO_PERMISSIONS')
    error.status = 409
    throw error
  }
  await recordAudit(db, { entityType: 'PROJECT', entityId: projectId, action: 'TEAM_ROLE_CHANGED', payload: { membershipId, role } })
  return membership
}

export async function removeProjectTeamMember(projectId, input, { db = prisma, viewer } = {}) {
  const { membershipId } = zRemoveMember.parse(input)
  const workspace = await projectWorkspace(db, projectId)
  assertTeamWritable(workspace.businessId, viewer)
  const membership = await db.membership.findFirst({ where: mutableMembershipWhere(workspace, membershipId) })
  if (!membership) throw new Error('Membership is not mutable in this project scope')
  // @req FR-191 — revoke, never delete. The hard delete this replaces destroyed
  // the evidence that the grant existed and left the audit event's `entityId`
  // pointing at a row that was gone (ADR-077 D2).
  await revokeMembership({ membershipId, reason: `project-team removal:${projectId}` }, { db, resolve: async () => viewer })
  await recordAudit(db, { entityType: 'PROJECT', entityId: projectId, action: 'TEAM_MEMBER_REMOVED', payload: { membershipId, personId: membership.personId } })
  return { id: membershipId }
}
