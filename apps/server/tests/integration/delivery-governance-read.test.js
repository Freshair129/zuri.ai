import { randomUUID } from 'node:crypto'
import { createBusiness, createWorkspace } from '../factories/scope'
import { createProjectFile, deleteProjectFile } from '@/modules/project-manager/application/project-file-service'
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createPmApprovalContext, createPmApprovalFixture, pmApprovalInput } from '../helpers/pm-approval-fixture'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { decideApproval, requestApproval } from '@/modules/project-manager/application/approval-gateway'
import { createItem } from '@/modules/project-manager/application/work-service'
import {
  getGovernanceOverview,
  listProjectActivity,
  listProjectApprovals,
} from '@/modules/project-manager/application/delivery-governance-read'

// @req FR-302, FR-304, FR-305 — the review queue, activity feed and Project
// picker are Project-readable projections that change nothing.
// @spec ADR-103, SEC-001, SEC-008
// @tested tests/integration/delivery-governance-read.test.js

let context, requester, reviewer, fixture, other, outsider, sameTenantOtherBusinessViewer

describe('Delivery Governance reads', () => {
  beforeAll(async () => {
    context = await createPmApprovalContext({ label: 'governance' })
    ;({ requester, reviewer } = context)
    fixture = await createPmApprovalFixture({ db: prisma, label: 'GOV-A', context })
    other = await createPmApprovalFixture({ db: prisma, label: 'GOV-B', context })
    outsider = ownsElsewhere()
    const otherBusiness = await createBusiness({
      tenantId: context.tenant.id,
      name: 'Governance other Business',
      code: `BUS-GOV-OTHER-${randomUUID()}`,
    })
    const person = await prisma.person.create({ data: { code: `PER-${randomUUID()}`, displayName: 'OTHER BUSINESS' } })
    await prisma.membership.create({ data: {
      personId: person.id,
      tenantId: context.tenant.id,
      businessId: otherBusiness.id,
      role: 'MEMBER',
      domainKeysJson: JSON.stringify(['projects']),
    } })
    sameTenantOtherBusinessViewer = makeViewer(await resolveViewer({ principalId: person.id, db: prisma }))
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

  it('refuses a same-Tenant viewer who sees a different Business', async () => {
    await expect(listProjectApprovals(fixture.project.id, { viewer: sameTenantOtherBusinessViewer })).rejects.toMatchObject({ status: 404 })
    await expect(listProjectActivity(fixture.project.id, { viewer: sameTenantOtherBusinessViewer })).rejects.toMatchObject({ status: 404 })
    await expect(getGovernanceOverview(context.business.id, { viewer: sameTenantOtherBusinessViewer })).rejects.toMatchObject({ status: 404 })
  })

  it('counts every unexpired pending review beyond the displayed approval page', async () => {
    const bulk = await createPmApprovalFixture({ db: prisma, label: 'GOV-BULK', context })
    await requestApproval(pmApprovalInput(bulk), { viewer: requester })
    const now = new Date()
    const rows = Array.from({ length: 201 }, (_, index) => {
      const expired = index === 0
      const createdAt = expired ? new Date(now.getTime() - 5_000) : new Date(now.getTime() - 60_000)
      return {
        id: randomUUID(),
        approvalRequestId: randomUUID(),
        tenantId: context.tenant.id,
        businessId: context.business.id,
        workspaceId: context.workspace.id,
        projectId: bulk.project.id,
        executionRunDbId: bulk.run.id,
        executionStepDbId: bulk.step.id,
        executionRunId: bulk.run.executionRunId,
        executionStepId: bulk.step.executionStepId,
        actionClass: 'PROJECT_WRITE',
        effectKey: `governance-bulk-${index}`,
        eligibleReviewerCapability: 'product.work.write',
        policyVersion: 'governance-count-test.v1',
        requestedByPersonId: requester.principal.id,
        requestDigest: randomUUID(),
        expiresAt: expired ? new Date(now.getTime() - 1_000) : new Date(now.getTime() + 60 * 60 * 1000),
        requestedAt: createdAt,
        createdAt,
      }
    })
    await prisma.projectApprovalRequest.createMany({ data: rows })

    const result = await listProjectApprovals(bulk.project.id, { viewer: reviewer, now })
    expect(result.approvals).toHaveLength(200)
    expect(result.truncated).toBe(true)
    expect(result.pendingCount).toBe(201)
  })

  it('returns this Project activity with titles and actors, never payloads or another Project', async () => {
    await requestApproval(pmApprovalInput(other), { viewer: requester })
    const [otherWorkstream, otherWorkItem, otherApproval] = await Promise.all([
      prisma.workstream.findFirst({ where: { projectId: other.project.id }, select: { id: true } }),
      prisma.workItem.findFirst({ where: { workstream: { projectId: other.project.id } }, select: { id: true } }),
      prisma.projectApprovalRequest.findFirst({ where: { projectId: other.project.id }, select: { id: true } }),
    ])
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
    const otherIds = new Set([other.project.id, other.run.executionRunId, otherWorkstream.id, otherWorkItem.id, otherApproval.id])
    expect(feed.events.some((event) => otherIds.has(event.entityId))).toBe(false)
    for (let index = 1; index < feed.events.length; index += 1) {
      const previous = feed.events[index - 1]
      const current = feed.events[index]
      expect(new Date(previous.occurredAt).getTime()).toBeGreaterThanOrEqual(new Date(current.occurredAt).getTime())
      if (previous.occurredAt === current.occurredAt) expect(previous.id > current.id).toBe(true)
    }
    expect(feed.entityTypes).toContain('PROJECT_APPROVAL_REQUEST')
    await prisma.projectApprovalRequest.delete({ where: { id: otherApproval.id } })
  })

  it('keeps activity results correct while splitting record ids into small query chunks', async () => {
    const workstream = await prisma.workstream.findFirst({ where: { projectId: fixture.project.id }, select: { id: true } })
    const addedItems = []
    for (let index = 0; index < 5; index += 1) {
      addedItems.push(await createItem({ workstreamId: workstream.id, title: `Chunk item ${index}`, subtype: 'TASK' }, { viewer: requester }))
    }
    const tiedAt = new Date('2026-12-25T00:00:00.000Z')
    await prisma.auditEvent.updateMany({
      where: { entityType: 'WORK_ITEM', entityId: { in: addedItems.map((item) => item.id) }, action: 'CREATED' },
      data: { occurredAt: tiedAt },
    })
    const whole = await listProjectActivity(fixture.project.id, { viewer: requester, limit: 100 })
    const calls = []
    const trackedDb = new Proxy(prisma, {
      get(target, property) {
        if (property === 'auditEvent') {
          return new Proxy(target.auditEvent, {
            get(delegate, method) {
              const operation = delegate[method]
              if (typeof operation !== 'function') return operation
              return (...args) => {
                if (['count', 'findMany', 'groupBy'].includes(method)) calls.push({ method, args: args[0] })
                return operation.apply(delegate, args)
              }
            },
          })
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const chunked = await listProjectActivity(fixture.project.id, {
      viewer: requester,
      db: trackedDb,
      limit: 100,
      activityChunkSize: 2,
    })
    const [wholeFirstPage, chunkedFirstPage, wholeSecondPage, chunkedSecondPage] = await Promise.all([
      listProjectActivity(fixture.project.id, { viewer: requester, limit: 3 }),
      listProjectActivity(fixture.project.id, { viewer: requester, db: trackedDb, limit: 3, activityChunkSize: 2 }),
      listProjectActivity(fixture.project.id, { viewer: requester, limit: 3, page: 2 }),
      listProjectActivity(fixture.project.id, { viewer: requester, db: trackedDb, limit: 3, page: 2, activityChunkSize: 2 }),
    ])
    const entityIdChunkSizes = calls.flatMap(({ args }) => {
      const where = args?.where
      const clauses = where?.OR || (where ? [where] : [])
      return clauses.flatMap((clause) => Array.isArray(clause.entityId?.in) ? [clause.entityId.in.length] : [])
    })

    expect(entityIdChunkSizes.length).toBeGreaterThan(2)
    expect(entityIdChunkSizes).toContain(2)
    expect(entityIdChunkSizes.every((size) => size <= 2)).toBe(true)
    expect(chunked.events).toEqual(whole.events)
    expect(chunked.total).toBe(whole.total)
    expect(chunked.hasMore).toBe(whole.hasMore)
    expect(chunked.entityTypes).toEqual(whole.entityTypes)
    expect(chunkedFirstPage.events).toEqual(wholeFirstPage.events)
    expect(chunkedFirstPage.hasMore).toBe(true)
    expect(chunkedSecondPage.events).toEqual(wholeSecondPage.events)
    expect(chunkedSecondPage.total).toBe(wholeSecondPage.total)
    expect(chunkedSecondPage.hasMore).toBe(wholeSecondPage.hasMore)
    const distantPageStart = calls.length
    const distantPage = await listProjectActivity(fixture.project.id, {
      viewer: requester,
      db: trackedDb,
      page: Number.MAX_SAFE_INTEGER,
      limit: 100,
      activityChunkSize: 2,
    })
    const distantPageEventQueries = calls.slice(distantPageStart).filter(({ method, args }) => {
      const clauses = args?.where?.OR || (args?.where ? [args.where] : [])
      return method === 'findMany' && clauses.some((clause) => Array.isArray(clause.entityId?.in))
    })
    expect(distantPage.events).toEqual([])
    expect(distantPage.total).toBe(whole.total)
    expect(distantPage.hasMore).toBe(false)
    expect(distantPageEventQueries).toEqual([])
    const tiedIds = chunked.events.filter((event) => addedItems.some((item) => item.id === event.entityId)).map((event) => event.id)
    expect(tiedIds).toHaveLength(5)
    expect(tiedIds).toEqual([...tiedIds].sort().reverse())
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
    expect((await listProjectApprovals(shared.project.id, { viewer: sameTenantOtherBusinessViewer })).approvals).toEqual([])
    const activity = await listProjectActivity(shared.project.id, { viewer: sameTenantOtherBusinessViewer })
    expect(activity.events.some((event) => event.entityType === 'PROJECT_APPROVAL_REQUEST')).toBe(false)
  })
})
