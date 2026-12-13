import { describe, it, expect, beforeAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createPortfolio, createTenant, createBusiness, createWorkspace } from '../factories/scope'
import { makeViewer, makeOperatorViewer } from '../factories/viewer'
import { exportTenantData, TENANT_EXPORT_ALLOWLIST, TENANT_EXPORT_SCHEMA_VERSION } from '@/modules/identity/tenant-data-export-service'
import { GET } from '@/app/api/tenant/export/route'

// @req FR-298 — Tenant OWNER read-only export: allowlisted fields, strict tenant isolation, audited.
// @spec SEC-001, SEC-003
// @tested tests/integration/tenant-data-export.test.js

const sfx = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()
const SECRET = `SECRET-${sfx}`
let A, B

async function seedTenant(label, portfolioId) {
  const tenant = await createTenant({ portfolioId, name: `Export ${label}`, code: `TNT-EXP-${label}-${sfx}` })
  const business = await createBusiness({ tenantId: tenant.id, name: `Biz ${label}`, code: `BUS-EXP-${label}-${sfx}` })
  const workspace = await createWorkspace({ scopeType: 'BUSINESS', businessId: business.id, tenantId: tenant.id, name: `WS ${label}`, code: `WS-EXP-${label}-${sfx}` })
  const project = await prisma.project.create({ data: { code: `PRJ-EXP-${label}-${sfx}`, businessId: business.id, workspaceId: workspace.id, name: `Project ${label}` } })
  const workstream = await prisma.workstream.create({ data: { code: `WST-EXP-${label}-${sfx}`, projectId: project.id, name: `Stream ${label}`, executionMode: 'MANUAL', progressStrategy: 'WEIGHTED' } })
  const item = await prisma.workItem.create({ data: { code: `WI-EXP-${label}-${sfx}`, workstreamId: workstream.id, subtype: 'TASK', title: `Task ${label}`, metadataJson: JSON.stringify({ leak: SECRET }) } })
  const person = await prisma.person.create({ data: { code: `PER-EXP-${label}-${sfx}`, displayName: `Person ${label}`, email: `${label.toLowerCase()}-${sfx}@example.test` } })
  await prisma.personCredential.create({ data: { personId: person.id, passwordHash: SECRET } })
  await prisma.passwordResetToken.create({ data: { personId: person.id, token: `${SECRET}-${label}`, expiresAt: new Date(Date.now() + 1e6) } })
  const membership = await prisma.membership.create({ data: { personId: person.id, tenantId: tenant.id, businessId: business.id, scopeType: 'BUSINESS', role: 'OWNER', domainKeysJson: '["projects"]' } })
  await prisma.auditEvent.create({ data: { entityType: 'PROJECT', entityId: project.id, action: 'CREATED', tenantId: tenant.id, businessId: business.id, payloadJson: JSON.stringify({ leak: SECRET }) } })
  return { tenant, business, workspace, project, workstream, item, person, membership }
}

const ownerOf = (tenantId, personId) => makeViewer({
  role: 'OWNER', visibleBusinessIds: [], ownedBusinessIds: [], ownedTenantIds: [tenantId], principal: { id: personId, code: 'P', displayName: 'Owner' },
})

describe('exportTenantData (FR-298)', () => {
  beforeAll(async () => {
    const pf = await createPortfolio({ name: 'Export Group', code: `PF-EXP-${sfx}` })
    A = await seedTenant('A', pf.id)
    B = await seedTenant('B', pf.id)
  })

  it('exports the owner’s own tenant and none of another tenant’s rows', async () => {
    const out = await exportTenantData({ viewer: ownerOf(A.tenant.id, A.person.id) })
    expect(out.schemaVersion).toBe(TENANT_EXPORT_SCHEMA_VERSION)
    expect(out.tenant.id).toBe(A.tenant.id)
    expect(out.data.businesses.map((r) => r.id)).toEqual([A.business.id])
    expect(out.data.projects.map((r) => r.id)).toEqual([A.project.id])
    expect(out.data.workItems.map((r) => r.id)).toEqual([A.item.id])
    expect(out.data.people.map((r) => r.id)).toEqual([A.person.id])
    expect(out.data.memberships.map((r) => r.id)).toEqual([A.membership.id])
    expect(out.data.memberships[0].domainKeys).toEqual(['projects'])
    const text = JSON.stringify(out)
    for (const id of [B.tenant.id, B.business.id, B.project.id, B.item.id, B.person.id, B.workspace.id, B.membership.id]) {
      expect(text).not.toContain(id)
    }
    expect(text).not.toContain(`Project B`)
    expect(text).not.toContain(`b-${sfx.toLowerCase()}@example.test`)
    expect(out.auditSummary.recent.every((e) => e.tenantId === A.tenant.id)).toBe(true)
  })

  it('never emits secrets or free-form payload columns', async () => {
    const out = await exportTenantData({ viewer: ownerOf(A.tenant.id, A.person.id) })
    const text = JSON.stringify(out)
    expect(text).not.toContain(SECRET)
    expect(text).not.toMatch(/passwordHash|"token"|metadataJson|payloadJson/)
    const credentialLike = /password|secret|token|apiKey|credential|hash/i
    for (const fields of Object.values(TENANT_EXPORT_ALLOWLIST)) {
      for (const key of Object.keys(fields)) expect(key).not.toMatch(credentialLike)
    }
  })

  it('refuses non-owners with a 404 identical to a missing tenant', async () => {
    const refusal = async (viewer, tenantId) => {
      try { await exportTenantData({ viewer, tenantId }); return null } catch (e) { return { status: e.status, code: e.code } }
    }
    const ownerOfB = ownerOf(B.tenant.id, B.person.id)
    const cross = await refusal(ownerOfB, A.tenant.id)
    const missing = await refusal(ownerOfB, randomUUID())
    expect(cross).toEqual({ status: 404, code: 'TENANT_NOT_FOUND' })
    expect(cross).toEqual(missing)
    // Business ownership, plain membership and installation-operator authority do not confer it.
    expect((await refusal(makeViewer({ visibleBusinessIds: [A.business.id], ownedBusinessIds: [A.business.id] }), A.tenant.id)).status).toBe(404)
    expect((await refusal(makeViewer({ role: 'MEMBER', visibleBusinessIds: [A.business.id] }), A.tenant.id)).status).toBe(404)
    expect((await refusal(makeOperatorViewer({ visibleBusinessIds: [], ownedBusinessIds: [] }), A.tenant.id)).status).toBe(404)
    expect((await refusal({ ownedTenantIds: [A.tenant.id] }, A.tenant.id)).status).toBe(401)
  })

  it('pages a collection by cursor and writes an audit event per export', async () => {
    const viewer = ownerOf(A.tenant.id, A.person.id)
    const before = await prisma.auditEvent.count({ where: { action: 'TENANT_DATA_EXPORTED', tenantId: A.tenant.id } })
    const page = await exportTenantData({ viewer, collection: 'projects' })
    expect(Object.keys(page.data)).toEqual(['projects'])
    expect(page.pages.projects.nextCursor).toBeNull()
    await expect(exportTenantData({ viewer, collection: 'nope' })).rejects.toMatchObject({ status: 400 })
    await expect(exportTenantData({ viewer, cursor: 'x' })).rejects.toMatchObject({ status: 400 })
    const events = await prisma.auditEvent.findMany({ where: { action: 'TENANT_DATA_EXPORTED', tenantId: A.tenant.id } })
    expect(events.length).toBe(before + 1)
    expect(events[0]).toMatchObject({ entityType: 'TENANT_DATA_EXPORT', entityId: A.tenant.id, actorId: A.person.id })
  })

  it('the route returns a no-store attachment for an owner and 404 for a stranger', async () => {
    const url = (q = '') => new Request(`http://localhost/api/tenant/export${q}`)
    const ok = await GET(url(), { viewer: ownerOf(A.tenant.id, A.person.id) })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(ok.headers.get('content-disposition')).toContain('attachment')
    expect((await ok.json()).tenant.id).toBe(A.tenant.id)
    const denied = await GET(url(`?tenantId=${A.tenant.id}`), { viewer: ownerOf(B.tenant.id, B.person.id) })
    expect(denied.status).toBe(404)
  })
})
