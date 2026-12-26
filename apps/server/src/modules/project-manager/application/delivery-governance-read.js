import prisma from '@/lib/db'
import { SATISFIED_GATE_STATUSES } from '@/lib/validation/enums'
import { hasPermission } from '@/modules/identity/rbac'
import { seesBusiness } from '@/modules/identity/viewer-authority'
import { approvalDto } from './approval-gateway'
import { loadAuthorizedProject } from './project-execution-trace-service'

// @req FR-302 — every FR-272 approval request of one Project, with what this
// viewer may still decide.
// @req FR-304 — the Project's own audit events, without payloads or snapshots.
// @req FR-305 — pending reviews and open required gates per readable Project.
// @spec ADR-103, SEC-001, SEC-008 — reads only; the decision route re-checks
// every eligibility rule and stays the authority.
// @tested tests/integration/delivery-governance-read.test.js

export const APPROVAL_LIST_LIMIT = 200
export const ACTIVITY_DEFAULT_LIMIT = 50
export const ACTIVITY_MAX_LIMIT = 100
export const ACTIVITY_ENTITY_ID_CHUNK_SIZE = 5000

function chunks(ids, size) {
  const unique = [...new Set(ids.filter(Boolean))]
  const result = []
  for (let index = 0; index < unique.length; index += size) result.push(unique.slice(index, index + size))
  return result
}

function approvalScope(project, viewer) {
  if (project.businessId) return { businessId: project.businessId }
  if (viewer?.isPlatform) return {}
  return { businessId: { in: [...new Set(viewer?.visibleBusinessIds || [])] } }
}

function approvalWhereClauses(projectId, scope) {
  const businessIds = scope.businessId?.in
  if (Array.isArray(businessIds)) {
    return chunks(businessIds, ACTIVITY_ENTITY_ID_CHUNK_SIZE)
      .map((ids) => ({ projectId, businessId: { in: ids } }))
  }
  return [{ projectId, ...scope }]
}

function newestFirst(left, right) {
  const byDate = new Date(right.createdAt || right.occurredAt).getTime()
    - new Date(left.createdAt || left.occurredAt).getTime()
  if (byDate) return byDate
  return left.id === right.id ? 0 : left.id < right.id ? 1 : -1
}

async function personNames(db, ids) {
  const wanted = [...new Set(ids.filter(Boolean))]
  if (!wanted.length) return new Map()
  const rows = await db.person.findMany({ where: { id: { in: wanted } }, select: { id: true, displayName: true } })
  return new Map(rows.map((row) => [row.id, row.displayName]))
}

export async function listProjectApprovals(projectId, { viewer, db = prisma, now = new Date() } = {}) {
  const project = await loadAuthorizedProject(projectId, { viewer, db })
  const clauses = approvalWhereClauses(projectId, approvalScope(project, viewer))
  const [rowGroups, pendingCounts] = await Promise.all([
    Promise.all(clauses.map((where) => db.projectApprovalRequest.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: APPROVAL_LIST_LIMIT + 1,
    }))),
    Promise.all(clauses.map((where) => db.projectApprovalRequest.count({
      where: { ...where, state: 'PENDING', expiresAt: { gt: now } },
    }))),
  ])
  const rows = rowGroups.flat().sort(newestFirst)
  const approvals = rows.slice(0, APPROVAL_LIST_LIMIT).map(approvalDto)
  const names = await personNames(db, approvals.flatMap((row) => [row.requestedByPersonId, row.decidedByPersonId]))
  const viewerId = viewer?.principal?.id || viewer?.personId || null
  const items = approvals.map((row) => {
    const expired = row.state === 'PENDING' && new Date(row.expiresAt).getTime() <= now.getTime()
    const state = expired ? 'EXPIRED' : row.state
    const ownRequest = Boolean(viewerId) && row.requestedByPersonId === viewerId
    return {
      approvalRequestId: row.approvalRequestId,
      executionRunId: row.executionRunId,
      actionClass: row.actionClass,
      effectKey: row.effectKey,
      state,
      commitSha: row.commitSha,
      payloadSummary: row.payloadSummary,
      expectedEffects: row.expectedEffects,
      requestedByName: names.get(row.requestedByPersonId) || null,
      requestedAt: row.requestedAt,
      expiresAt: row.expiresAt,
      decidedByName: names.get(row.decidedByPersonId) || null,
      decidedAt: row.decidedAt,
      decisionReason: row.decisionReason,
      ownRequest,
      canDecide: state === 'PENDING' && Boolean(viewerId) && !ownRequest
        && hasPermission(viewer, row.businessId, row.eligibleReviewerCapability),
    }
  })
  return {
    approvals: items,
    pendingCount: pendingCounts.reduce((total, count) => total + count, 0),
    truncated: rows.length > APPROVAL_LIST_LIMIT,
    limit: APPROVAL_LIST_LIMIT,
  }
}

// Every record of the Project, deleted ones included: their removal is history.
async function projectRecords(db, project, viewer) {
  const projectId = project.id
  // Project files are the one record here that is deleted outright, so their
  // history is found again through the Project id their audit event recorded.
  const removedFiles = await db.auditEvent.findMany({
    where: { entityType: 'PROJECT_FILE', payloadJson: { contains: `"projectId":"${projectId}"` } },
    select: { entityId: true },
  })
  const [workstreams, containers, items, milestones, gates, legacyFiles, files, runs] = await Promise.all([
    db.workstream.findMany({ where: { projectId }, select: { id: true, name: true } }),
    db.workContainer.findMany({ where: { workstream: { projectId } }, select: { id: true, title: true } }),
    db.workItem.findMany({ where: { workstream: { projectId } }, select: { id: true, title: true } }),
    db.milestone.findMany({ where: { projectId }, select: { id: true, title: true } }),
    db.gate.findMany({ where: { projectId }, select: { id: true, title: true } }),
    db.projectFile.findMany({ where: { projectId }, select: { id: true, name: true } }),
    db.fileAsset.findMany({ where: { projectId }, select: { id: true, name: true } }),
    db.projectExecutionRun.findMany({ where: { projectId }, select: { executionRunId: true } }),
  ])
  const approvalClauses = approvalWhereClauses(projectId, approvalScope(project, viewer))
  const approvals = (await Promise.all(approvalClauses.map((where) => db.projectApprovalRequest.findMany({
    where,
    select: { id: true, actionClass: true },
  })))).flat()
  const byType = new Map()
  const add = (type, rows, title = () => null, key = (row) => row.id) => {
    if (rows.length) byType.set(type, new Map(rows.map((row) => [key(row), title(row)])))
  }
  add('PROJECT', [project], (row) => row.name)
  add('WORKSTREAM', workstreams, (row) => row.name)
  add('WORK_CONTAINER', containers, (row) => row.title)
  add('WORK_ITEM', items, (row) => row.title)
  add('MILESTONE', milestones, (row) => row.title)
  add('GATE', gates, (row) => row.title)
  const liveFiles = new Set(legacyFiles.map((row) => row.id))
  add('PROJECT_FILE', [...legacyFiles, ...removedFiles.filter((row) => !liveFiles.has(row.entityId)).map((row) => ({ id: row.entityId }))], (row) => row.name || null)
  add('FILE_ASSET', files, (row) => row.name)
  add('EXECUTION_RUN', runs, () => null, (row) => row.executionRunId)
  add('PROJECT_APPROVAL_REQUEST', approvals, (row) => row.actionClass)
  return byType
}

export async function listProjectActivity(projectId, {
  viewer, db = prisma, page = 1, limit = ACTIVITY_DEFAULT_LIMIT, entityType = null,
  activityChunkSize = ACTIVITY_ENTITY_ID_CHUNK_SIZE,
} = {}) {
  const project = await loadAuthorizedProject(projectId, { viewer, db })
  const byType = await projectRecords(db, project, viewer)
  const requestedChunkSize = Math.trunc(Number(activityChunkSize)) || ACTIVITY_ENTITY_ID_CHUNK_SIZE
  const chunkSize = Math.min(Math.max(requestedChunkSize, 1), ACTIVITY_ENTITY_ID_CHUNK_SIZE)
  const scoped = [...byType].flatMap(([type, records]) => chunks([...records.keys()], chunkSize)
    .map((ids) => ({ entityType: type, entityId: { in: ids } })))
  const matching = entityType ? scoped.filter((clause) => clause.entityType === entityType) : scoped
  const size = Math.min(Math.max(Number(limit) || ACTIVITY_DEFAULT_LIMIT, 1), ACTIVITY_MAX_LIMIT)
  const current = Math.max(Math.trunc(Number(page) || 1), 1)
  const counts = await Promise.all(scoped.map((where) => db.auditEvent.count({ where })))
  const total = counts.reduce((sum, count, index) => {
    return !entityType || scoped[index].entityType === entityType ? sum + count : sum
  }, 0)
  const start = (current - 1) * size
  const end = Math.min(current * size, total)
  const rowGroups = start < total
    ? await Promise.all(matching.map((where) => db.auditEvent.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: end,
      select: { id: true, occurredAt: true, action: true, entityType: true, entityId: true, actorType: true, actorId: true },
    })))
    : []
  const rows = rowGroups.flat().sort(newestFirst).slice(start, end)
  const entityTypes = [...new Set(scoped.filter((_, index) => counts[index] > 0).map((clause) => clause.entityType))].sort()
  const names = await personNames(db, rows.map((row) => row.actorId))
  return {
    events: rows.map((row) => ({
      id: row.id,
      occurredAt: row.occurredAt.toISOString(),
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      title: byType.get(row.entityType)?.get(row.entityId) || null,
      actorType: row.actorType,
      actorName: names.get(row.actorId) || null,
    })),
    entityTypes,
    page: current,
    limit: size,
    total,
    hasMore: current * size < total,
  }
}

export async function getGovernanceOverview(businessId, { viewer, db = prisma, now = new Date() } = {}) {
  if (!businessId || !seesBusiness(viewer, businessId)) {
    const error = new Error('Business not found')
    error.status = 404
    throw error
  }
  const projects = await db.project.findMany({
    where: { businessId, deletedAt: null },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, code: true, name: true },
  })
  const projectIds = projects.map((row) => row.id)
  const [approvals, gates] = await Promise.all([
    db.projectApprovalRequest.findMany({
      where: { projectId: { in: projectIds }, businessId, state: 'PENDING', expiresAt: { gt: now } },
      select: { projectId: true },
    }),
    db.gate.findMany({
      where: { projectId: { in: projectIds }, required: true },
      select: { projectId: true, status: true },
    }),
  ])
  return {
    projects: projects.map((project) => {
      const required = gates.filter((gate) => gate.projectId === project.id)
      return {
        ...project,
        pendingReviews: approvals.filter((row) => row.projectId === project.id).length,
        requiredGates: required.length,
        openRequiredGates: required.filter((gate) => !SATISFIED_GATE_STATUSES.includes(gate.status)).length,
      }
    }),
  }
}
