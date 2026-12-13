// @req FR-298 — a Tenant OWNER downloads a portable, read-only JSON export of
//   their own Tenant's data: structure, projects, work, people and access grants
//   as non-secret fields, plus an audit-event summary. Every field is on an
//   explicit per-model allowlist; nothing is excluded by name, so a column added
//   to a model later is absent from the export until someone adds it here.
// @spec SEC-001 — Tenant is the isolation boundary: every query is scoped by the
//   requested Tenant id alone, and authority is `ownsTenant`, never role,
//   visibility or Business ownership.
// @spec SEC-003 — the export is itself audited (TENANT_DATA_EXPORTED).
// @spec BR-008
// @tested tests/integration/tenant-data-export.test.js

import prisma from '@/lib/db'
import { recordAudit, safeParse } from '@/modules/project-manager/application/audit'
import { ownsTenant } from './viewer-authority'

export const TENANT_EXPORT_SCHEMA_VERSION = 'zuri-tenant-export.v1'
/** Hard cap per collection per request. Larger collections continue by cursor. */
export const TENANT_EXPORT_PAGE_LIMIT = 2000
/** Most recent audit events summarised; the audit stream itself is never dumped. */
export const TENANT_EXPORT_AUDIT_LIMIT = 500

const failure = (status, code, message) => Object.assign(new Error(message || code), { status, code })
const notFound = () => failure(404, 'TENANT_NOT_FOUND', 'Tenant not found')

const pick = (...keys) => Object.freeze(Object.fromEntries(keys.map((key) => [key, true])))

/**
 * The allowlist. Only the keys listed are selected from the database, so a secret
 * can neither be read nor serialised. Credential-bearing models (PersonCredential,
 * PasswordResetToken, AccessInvite, ApiAccessKey, PluginSession, LINE account
 * secrets, MFA material, sessions) have no entry here at all.
 * Free-form JSON columns (metadataJson, payloadJson, ...) are deliberately absent.
 */
export const TENANT_EXPORT_ALLOWLIST = Object.freeze({
  businesses: pick('id', 'code', 'tenantId', 'name', 'status', 'createdAt', 'updatedAt'),
  workspaces: pick('id', 'code', 'name', 'scopeType', 'tenantId', 'businessId', 'status', 'createdAt', 'updatedAt'),
  projects: pick('id', 'code', 'businessId', 'workspaceId', 'name', 'description', 'type', 'status', 'priority',
    'picPersonId', 'startAt', 'targetAt', 'deletedAt', 'createdAt', 'updatedAt'),
  workstreams: pick('id', 'code', 'projectId', 'name', 'executionMode', 'status', 'deletedAt', 'createdAt', 'updatedAt'),
  workItems: pick('id', 'code', 'workstreamId', 'subtype', 'title', 'status', 'assigneeRef', 'startAt', 'targetAt',
    'deletedAt', 'createdAt', 'updatedAt'),
  milestones: pick('id', 'code', 'projectId', 'workstreamId', 'title', 'status', 'targetAt', 'completedAt',
    'createdAt', 'updatedAt'),
  people: pick('id', 'code', 'displayName', 'email', 'firstName', 'lastName', 'phone', 'createdAt'),
  memberships: pick('id', 'personId', 'tenantId', 'businessId', 'scopeType', 'role', 'status', 'domainKeysJson',
    'grantSource', 'expiresAt', 'suspendedAt', 'revokedAt', 'createdAt', 'updatedAt'),
  auditEvents: pick('id', 'entityType', 'entityId', 'action', 'actorType', 'actorId', 'occurredAt', 'tenantId',
    'businessId', 'reason'),
})

export const TENANT_EXPORT_COLLECTIONS = Object.freeze([
  'businesses', 'workspaces', 'projects', 'workstreams', 'workItems', 'milestones', 'people', 'memberships',
])

function scopes(tenantId) {
  const projectWhere = {
    OR: [
      { business: { tenantId } },
      { workspace: { tenantId } },
      { workspace: { business: { tenantId } } },
    ],
  }
  return {
    businesses: { model: 'business', where: { tenantId } },
    workspaces: { model: 'workspace', where: { OR: [{ tenantId }, { business: { tenantId } }] } },
    projects: { model: 'project', where: projectWhere },
    workstreams: { model: 'workstream', where: { project: projectWhere } },
    workItems: { model: 'workItem', where: { workstream: { project: projectWhere } } },
    milestones: { model: 'milestone', where: { project: projectWhere } },
    people: { model: 'person', where: { memberships: { some: { tenantId } } } },
    memberships: { model: 'membership', where: { tenantId } },
  }
}

function shape(collection, row) {
  if (collection === 'memberships') {
    const { domainKeysJson, ...rest } = row
    const domains = safeParse(domainKeysJson, [])
    return { ...rest, domainKeys: Array.isArray(domains) ? domains : [] }
  }
  return row
}

async function readPage(db, collection, scope, cursor) {
  const rows = await db[scope.model].findMany({
    where: scope.where,
    select: TENANT_EXPORT_ALLOWLIST[collection],
    orderBy: { id: 'asc' },
    take: TENANT_EXPORT_PAGE_LIMIT + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  })
  const more = rows.length > TENANT_EXPORT_PAGE_LIMIT
  const page = more ? rows.slice(0, TENANT_EXPORT_PAGE_LIMIT) : rows
  return {
    items: page.map((row) => shape(collection, row)),
    nextCursor: more ? page[page.length - 1].id : null,
  }
}

async function readAuditSummary(db, tenantId, businessIds) {
  const where = { OR: [{ tenantId }, ...(businessIds.length ? [{ businessId: { in: businessIds } }] : [])] }
  const [total, rows, grouped] = await Promise.all([
    db.auditEvent.count({ where }),
    db.auditEvent.findMany({
      where, select: TENANT_EXPORT_ALLOWLIST.auditEvents,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: TENANT_EXPORT_AUDIT_LIMIT,
    }),
    db.auditEvent.groupBy({ by: ['entityType'], where, _count: { _all: true } }),
  ])
  return {
    total,
    byEntityType: Object.fromEntries(grouped.map((g) => [g.entityType, g._count._all])
      .sort(([a], [b]) => a.localeCompare(b))),
    recent: rows,
    recentLimit: TENANT_EXPORT_AUDIT_LIMIT,
    truncated: total > rows.length,
  }
}

/**
 * Resolve which Tenant to export. An explicit id must be owned; with none given a
 * viewer owning exactly one Tenant exports it, and owning several must choose.
 */
export function resolveExportTenantId(viewer, requested) {
  const owned = Array.isArray(viewer?.ownedTenantIds) ? viewer.ownedTenantIds.filter(Boolean) : []
  if (requested) return requested
  if (owned.length === 1) return owned[0]
  if (owned.length === 0) throw notFound()
  throw failure(400, 'TENANT_ID_REQUIRED', 'ต้องระบุ tenantId เมื่อเป็นเจ้าของมากกว่าหนึ่งองค์กร')
}

/**
 * Read-only export of one Tenant. Authority is `ownsTenant` only (an installation
 * operator or a Business owner is refused); a Tenant that is not the viewer's
 * answers exactly like one that does not exist.
 *
 * Paging: without `collection` the first page of every collection plus the audit
 * summary is returned, each collection reporting `nextCursor`. With `collection`
 * (and optionally `cursor`) only that collection's page is returned.
 */
export async function exportTenantData({ viewer, tenantId, collection = null, cursor = null } = {}, { db = prisma, now = () => new Date() } = {}) {
  if (!viewer?.principal?.id) throw failure(401, 'AUTHENTICATION_REQUIRED', 'ต้องเข้าสู่ระบบก่อน')
  const id = resolveExportTenantId(viewer, tenantId)
  if (!ownsTenant(viewer, id)) throw notFound()
  if (collection && !TENANT_EXPORT_COLLECTIONS.includes(collection)) {
    throw failure(400, 'EXPORT_COLLECTION_UNKNOWN', 'collection ไม่ถูกต้อง')
  }
  if (cursor && !collection) throw failure(400, 'EXPORT_CURSOR_NEEDS_COLLECTION', 'cursor ใช้ได้เมื่อระบุ collection')
  if (cursor && (typeof cursor !== 'string' || cursor.length > 64)) throw failure(400, 'EXPORT_CURSOR_INVALID', 'cursor ไม่ถูกต้อง')

  const tenant = await db.tenant.findUnique({
    where: { id },
    select: { id: true, code: true, name: true, status: true, createdAt: true, updatedAt: true },
  })
  if (!tenant) throw notFound()

  const scoped = scopes(id)
  const wanted = collection ? [collection] : TENANT_EXPORT_COLLECTIONS
  const data = {}
  const pages = {}
  for (const name of wanted) {
    try {
      const page = await readPage(db, name, scoped[name], cursor)
      data[name] = page.items
      pages[name] = { count: page.items.length, nextCursor: page.nextCursor }
    } catch (error) {
      // An unusable cursor (another model's id, a deleted row) is the caller's input.
      if (cursor && /cursor|record to .* not found/i.test(String(error?.message))) {
        throw failure(400, 'EXPORT_CURSOR_INVALID', 'cursor ไม่ถูกต้อง')
      }
      throw error
    }
  }

  let auditSummary
  if (!collection) {
    const businessIds = (await db.business.findMany({ where: { tenantId: id }, select: { id: true }, take: 5000 }))
      .map((b) => b.id)
    auditSummary = await readAuditSummary(db, id, businessIds)
  }

  const exportedAt = now()
  await recordAudit(db, {
    entityType: 'TENANT_DATA_EXPORT',
    entityId: id,
    action: 'TENANT_DATA_EXPORTED',
    actorType: 'LOCAL_USER',
    actorId: viewer.principal.id,
    tenantId: id,
    payload: { collection: collection ?? 'ALL', paged: Boolean(cursor), counts: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, v.count])) },
  })

  return {
    schemaVersion: TENANT_EXPORT_SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    tenant,
    limits: { pageLimit: TENANT_EXPORT_PAGE_LIMIT, auditLimit: TENANT_EXPORT_AUDIT_LIMIT },
    pages,
    data,
    ...(auditSummary ? { auditSummary } : {}),
    notice: 'ข้อมูลนี้ไม่รวมรหัสผ่าน โทเคน คีย์ API หรือความลับของช่องทางเชื่อมต่อ',
  }
}
