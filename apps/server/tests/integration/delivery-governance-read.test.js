import { createWorkspace } from '../factories/scope'
import { createProjectFile, deleteProjectFile } from '@/modules/project-manager/application/project-file-service'
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createPmApprovalContext, createPmApprovalFixture, pmApprovalInput } from '../helpers/pm-approval-fixture'
import { ownsElsewhere } from '../factories/viewer'
import { decideApproval, requestApproval } from '@/modules/project-manager/application/approval-gateway'
import {
  getGovernanceOverview,
  listProjectActivity,
  listProjectApprovals,
} from '@/modules/project-manager/application/delivery-governance-read'

// @req FR-302, FR-304, FR-305 — the review queue, activity feed and Project
// picker are Project-readable projections that change nothing.
// @spec ADR-103, SEC-001, SEC-008
// @tested tests/integration/delivery-governance-read.test.js

let context, requester, reviewer, fixture, other, outsider

describe('Delivery Governance reads', () => {
  beforeAll(async () => {
    context = await createPmApprovalContext({ label: 'governance' })
    ;({ requester, reviewer } = context)
    fixture = await createPmApprovalFixture({ db: prisma, label: 'GOV-A', context })
    other = await createPmApprovalFixture({ db: prisma, label: 'GOV-B', context })
    outsider = ownsElsewhere()
    await requestApproval(pmApprovalInput(fixture), { viewer: requester })
  })

  it('lists a Project approval with its names and lets only another eligible person decide', async () => {
    const mine = await listProjectApprovals(fixture.project.id, { viewer: requester })
    expect(mine.approvals).toHaveLength(1)
    expect(mine.approvals[0]).toMatchObject({ state: 'PENDING', ownRequest: true, canDecide: false, requestedByName: 'OWNER', actionClass: 'PROJECT_WRITE' })
    expect(mine.pendingCount).toBe(1)

    const theirs = await listProjectApprovals(fixture.project.id, { viewer: reviewer })
    expect(theirs.approvals[0]).toMatchObject({ ownRequest: false, canDecide: true })

    expect((await listProjectApprovals(other.project.id, { viewer: reviewer })).approvals).toEqual([])
  })

  it('shows a pending request past its expiry as expired, writing nothing', async () => {
    const before = await prisma.auditEvent.count()
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000)
    const result = await listProjectApprovals(fixture.project.id, { viewer: reviewer, now: later })
    expect(result.approvals[0]).toMatchObject({ state: 'EXPIRED', canDecide: false })
    expect(result.pendingCount).toBe(0)
    expect(await prisma.auditEvent.count()).toBe(before)
    expect((await prisma.projectApprovalRequest.findFirst({ where: { projectId: fixture.project.id } })).state).toBe('PENDING')
  })

  it('refuses a viewer who cannot read the Project', async () => {
    await expect(listProjectApprovals(fixture.project.id, { viewer: outsider })).rejects.toMatchObject({ status: 404 })
    await expect(listProjectActivity(fixture.project.id, { viewer: outsider })).rejects.toMatchObject({ status: 404 })
    await expect(getGovernanceOverview(context.business.id, { viewer: outsider })).rejects.toMatchObject({ status: 404 })
  })

  it('returns this Project activity with titles and actors, never payloads or another Project', async () => {
    const approval = await prisma.projectApprovalRequest.findFirst({ where: { projectId: fixture.project.id } })
    await decideApproval(approval.approvalRequestId, { decision: 'APPROVE' }, {
      viewer: reviewer, projectId: fixture.project.id, executionRunId: fixture.run.executionRunId,
    })
    const feed = await listProjectActivity(fixture.project.id, { viewer: requester, limit: 100 })
    expect(feed.events.length).toBeGreaterThan(1)
    const decision = feed.events.find((event) => event.action === 'PM_APPROVAL_APPROVED')
    expect(decision).toMatchObject({ entityType: 'PROJECT_APPROVAL_REQUEST', actorName: 'MEMBER' })
    for (const event of feed.events) {
      expect(Object.keys(event).sort()).toEqual(['action', 'actorName', 'actorType', 'entityId', 'entityType', 'id', 'occurredAt', 'title'])
    }
    const otherIds = new Set([other.project.id, other.run.executionRunId])
    expect(feed.events.some((event) => otherIds.has(event.entityId))).toBe(false)
    expect(feed.events.map((event) => event.occurredAt)).toEqual([...feed.events.map((event) => event.occurredAt)].sort().reverse())
    expect(feed.entityTypes).toContain('PROJECT_APPROVAL_REQUEST')
  })

  it('pages and filters activity', async () => {
    const first = await listProjectActivity(fixture.project.id, { viewer: requester, limit: 1 })
    expect(first).toMatchObject({ page: 1, hasMore: true })
    const second = await listProjectActivity(fixture.project.id, { viewer: requester, limit: 1, page: 2 })
    expect(second.events[0].id).not.toBe(first.events[0].id)
    const only = await listProjectActivity(fixture.project.id, { viewer: requester, entityType: 'PROJECT_APPROVAL_REQUEST' })
    expect(only.events.every((event) => event.entityType === 'PROJECT_APPROVAL_REQUEST')).toBe(true)
    expect(only.total).toBe(only.events.length)
  })

  it('counts pending reviews and unsatisfied required gates per Project of one Business', async () => {
    await requestApproval(pmApprovalInput(other), { viewer: requester })
    for (const [suffix, status, required] of [['open', 'OPEN', true], ['passed', 'PASSED', true], ['waived', 'WAIVED', true], ['optional', 'OPEN', false]]) {
      await prisma.gate.create({ data: { code: `GATE-${suffix}-${other.project.id}`, projectId: other.project.id, title: suffix, status, required } })
    }
    const overview = await getGovernanceOverview(context.business.id, { viewer: requester })
    const byId = Object.fromEntries(overview.projects.map((project) => [project.id, project]))
    expect(byId[other.project.id]).toMatchObject({ pendingReviews: 1, requiredGates: 3, openRequiredGates: 1 })
    expect(byId[fixture.project.id]).toMatchObject({ pendingReviews: 0, requiredGates: 0, openRequiredGates: 0 })
  })

  it('keeps the history of a removed project file, and of no other Project', async () => {
    const file = await createProjectFile(fixture.project.id, { name: 'ลบแล้ว.pdf', mime: 'application/pdf', size: 1, url: 'https://example.test/f.pdf' }, { viewer: requester })
    await deleteProjectFile(fixture.project.id, file.id, { viewer: requester })
    const mine = await listProjectActivity(fixture.project.id, { viewer: requester, entityType: 'PROJECT_FILE' })
    expect(mine.events.map((event) => event.action).sort()).toEqual(['CREATED', 'DELETED'])
    expect((await listProjectActivity(other.project.id, { viewer: requester, entityType: 'PROJECT_FILE' })).events).toEqual([])
  })

  it('lists the requests of a shared Project that has no Business of its own', async () => {
    const shared = await createPmApprovalFixture({ db: prisma, label: 'GOV-SHARED', context })
    await requestApproval(pmApprovalInput(shared), { viewer: requester })
    const space = await createWorkspace({ name: 'shared', code: `WS-SHARED-${shared.project.id}`, scopeType: 'TENANT', tenantId: context.tenant.id })
    await prisma.project.update({ where: { id: shared.project.id }, data: { businessId: null, workspaceId: space.id } })
    expect((await listProjectApprovals(shared.project.id, { viewer: requester })).approvals).toHaveLength(1)
  })
})
