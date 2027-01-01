import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'

import prisma from '@/lib/db'
import { createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { resolvePipelineImportViewer } from '@/modules/project-manager/application/pipeline-transaction'
import { makeOperatorViewer, makeViewer } from '../factories/viewer'
import {
  listApiAccessKeys,
  mintApiAccessKey,
  resolveApiAccessViewer,
  resolveServiceCredential,
  revokeApiAccessKey,
  rotateServiceCredential,
} from '@/modules/identity/api-access-auth'
import { isApiAccessFor, ownsBusiness, seesBusiness } from '@/modules/identity/viewer-authority'

// @req FR-317 — a Tenant service credential for an outside service: bound to one
// Tenant and named Businesses, with explicit scopes and an expiry, rotatable and
// revocable, refused by default. Existing Enterprise API keys are unchanged.
// @spec SEC-001, SEC-006, ADR-133
// @tested tests/integration/fr317-service-credential.test.js

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2027-01-01T00:00:00.000Z')
const later = (ms) => new Date(NOW.getTime() + ms)

let tenant, otherTenant, business, foreignBusiness

const operator = () => makeOperatorViewer({ visibleBusinessIds: [], ownedBusinessIds: [] })
const owner = (tenantId) =>
  makeViewer({ role: 'OWNER', visibleBusinessIds: [], ownedBusinessIds: [], ownedTenantIds: [tenantId] })
const request = (token) => ({
  headers: { get: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${token}` : null) },
})

const mint = (overrides = {}) => mintApiAccessKey({
  label: 'outside-service',
  tenantId: tenant.id,
  viewer: owner(tenant.id),
  scopes: ['customers:read'],
  businessIds: [business.id],
  expiresAt: later(30 * DAY).toISOString(),
  now: NOW,
  ...overrides,
})

beforeAll(async () => {
  const pf = await createPortfolio({ name: 'Service Credential Group', code: 'PF-SVCC' })
  tenant = await createTenant({ portfolioId: pf.id, name: 'Service Credential Tenant', code: 'TNT-SVCC' })
  otherTenant = await createTenant({ portfolioId: pf.id, name: 'Other Credential Tenant', code: 'TNT-SVCC-2' })
  business = await createBusiness({ tenantId: tenant.id, name: 'Bound Business', code: 'BIZ-SVCC' })
  foreignBusiness = await createBusiness({ tenantId: otherTenant.id, name: 'Foreign Business', code: 'BIZ-SVCC-2' })
})

describe('FR-317 minting a service credential', () => {
  it('stores scopes, Businesses, expiry and creator, and audits without token material', async () => {
    const viewer = owner(tenant.id)
    const minted = await mint({ viewer, scopes: ['customers:read', 'stock:read', 'stock:read'] })

    expect(minted.scopes).toEqual(['customers:read', 'stock:read'])
    expect(minted.businessIds).toEqual([business.id])
    expect(minted.expiresAt).toBe(later(30 * DAY).toISOString())
    const row = await prisma.apiAccessKey.findUnique({ where: { id: minted.id } })
    expect(row.createdById).toBe(viewer.principal.id)

    const audit = await prisma.auditEvent.findFirst({ where: { entityId: minted.id, action: 'API_ACCESS_KEY_MINTED' } })
    expect(audit.tenantId).toBe(tenant.id)
    expect(audit.payloadJson).toContain('stock:read')
    expect(audit.payloadJson).not.toContain(minted.key)
  })

  it.each([
    ['an unknown scope', { scopes: ['everything'] }, 'API_ACCESS_KEY_SCOPE_INVALID'],
    ['an empty scope list', { scopes: [] }, 'API_ACCESS_KEY_SCOPE_INVALID'],
    ['no Business', { businessIds: [] }, 'API_ACCESS_KEY_BUSINESS_INVALID'],
    ['no expiry', { expiresAt: undefined }, 'API_ACCESS_KEY_EXPIRY_INVALID'],
    ['an expiry in the past', { expiresAt: later(-DAY).toISOString() }, 'API_ACCESS_KEY_EXPIRY_INVALID'],
    ['an expiry beyond a year', { expiresAt: later(366 * DAY).toISOString() }, 'API_ACCESS_KEY_EXPIRY_INVALID'],
  ])('refuses %s', async (_name, overrides, code) => {
    await expect(mint(overrides)).rejects.toMatchObject({ status: 400, message: code })
  })

  it('refuses a Business of another Tenant', async () => {
    await expect(mint({ businessIds: [business.id, foreignBusiness.id] }))
      .rejects.toMatchObject({ status: 400, message: 'API_ACCESS_KEY_BUSINESS_INVALID' })
  })

  it('never falls back to an unrestricted key when scopes are left out', async () => {
    await expect(mint({ scopes: undefined }))
      .rejects.toMatchObject({ status: 400, message: 'API_ACCESS_KEY_SCOPE_INVALID' })
  })

  it('needs authority over the Tenant', async () => {
    await expect(mint({ viewer: owner(otherTenant.id) })).rejects.toMatchObject({ status: 403 })
  })
})

describe('FR-317 resolving a service credential', () => {
  it('accepts the named scope and yields a principal with no other authority', async () => {
    const minted = await mint()
    const viewer = await resolveServiceCredential(request(minted.key), { scope: 'customers:read', now: NOW })

    expect(viewer).toEqual({
      isServiceCredential: true,
      tenantId: tenant.id,
      businessIds: [business.id],
      scopes: ['customers:read'],
      serviceAccountId: minted.id,
    })
    expect(isApiAccessFor(viewer, tenant.id)).toBe(false)
    expect(seesBusiness(viewer, business.id)).toBe(false)
    expect(ownsBusiness(viewer, business.id)).toBe(false)
  })

  it('refuses a scope the credential does not hold with 403', async () => {
    const minted = await mint()
    await expect(resolveServiceCredential(request(minted.key), { scope: 'stock:write', now: NOW }))
      .rejects.toMatchObject({ status: 403, message: 'API_ACCESS_KEY_SCOPE_DENIED' })
  })

  it('refuses a route that names no known scope', async () => {
    const minted = await mint()
    await expect(resolveServiceCredential(request(minted.key), { now: NOW })).rejects.toThrow('SERVICE_SCOPE_REQUIRED')
  })

  it('treats an expired or revoked credential as no credential', async () => {
    const expiring = await mint({ expiresAt: later(DAY).toISOString() })
    expect(await resolveServiceCredential(request(expiring.key), { scope: 'customers:read', now: later(DAY) })).toBeNull()

    const revoked = await mint()
    await revokeApiAccessKey(revoked.id, { viewer: owner(tenant.id) })
    expect(await resolveServiceCredential(request(revoked.key), { scope: 'customers:read', now: NOW })).toBeNull()
  })

  it('keeps the two credential kinds apart', async () => {
    const scoped = await mint()
    const legacy = await mintApiAccessKey({ label: 'legacy', tenantId: tenant.id, viewer: operator() })

    // A scoped credential must not reach the Tenant-wide Enterprise API, which
    // would ignore both its scopes and its Business binding.
    expect(await resolveApiAccessViewer(request(scoped.key))).toBeNull()
    expect(await resolveServiceCredential(request(legacy.key), { scope: 'customers:read', now: NOW })).toBeNull()
    expect(await resolveApiAccessViewer(request(legacy.key))).toEqual({
      isApiAccess: true, tenantId: tenant.id, serviceAccountId: legacy.id,
    })
  })
})

describe('FR-317 rotation and listing', () => {
  it('issues a successor with the same binding and ends the old one after the overlap', async () => {
    const old = await mint({ scopes: ['orders:write'] })
    const next = await rotateServiceCredential(old.id, { viewer: owner(tenant.id), overlapHours: 24, now: NOW })

    expect(next.key).not.toBe(old.key)
    expect(next).toMatchObject({ scopes: ['orders:write'], businessIds: [business.id], expiresAt: old.expiresAt })
    const scope = 'orders:write'
    expect(await resolveServiceCredential(request(old.key), { scope, now: later(DAY - 1000) })).not.toBeNull()
    expect(await resolveServiceCredential(request(old.key), { scope, now: later(DAY) })).toBeNull()
    expect(await resolveServiceCredential(request(next.key), { scope, now: later(DAY) })).not.toBeNull()
    expect(await prisma.auditEvent.count({ where: { entityId: old.id, action: 'API_ACCESS_KEY_ROTATED' } })).toBe(1)
  })

  it('gives the successor a fresh lifetime when a new expiry is named', async () => {
    const old = await mint()
    const expiresAt = later(90 * DAY).toISOString()
    const next = await rotateServiceCredential(old.id, { viewer: owner(tenant.id), expiresAt, now: NOW })
    expect(next.expiresAt).toBe(expiresAt)
  })

  it('rotates a credential only once', async () => {
    const old = await mint()
    await rotateServiceCredential(old.id, { viewer: owner(tenant.id), now: NOW })
    await expect(rotateServiceCredential(old.id, { viewer: owner(tenant.id), now: NOW }))
      .rejects.toMatchObject({ status: 409, message: 'API_ACCESS_KEY_NOT_ROTATABLE' })
  })

  it('refuses a legacy key, a long overlap and a viewer without authority', async () => {
    const legacy = await mintApiAccessKey({ label: 'legacy', tenantId: tenant.id, viewer: operator() })
    await expect(rotateServiceCredential(legacy.id, { viewer: operator(), now: NOW }))
      .rejects.toMatchObject({ status: 409 })

    const scoped = await mint()
    await expect(rotateServiceCredential(scoped.id, { viewer: owner(tenant.id), overlapHours: 169, now: NOW }))
      .rejects.toMatchObject({ status: 400, message: 'API_ACCESS_KEY_OVERLAP_INVALID' })
    await expect(rotateServiceCredential(scoped.id, { viewer: owner(otherTenant.id), now: NOW }))
      .rejects.toMatchObject({ status: 404 })
  })

  it('lists scopes, Businesses and expiry, and nothing secret', async () => {
    const minted = await mint()
    const { keys } = await listApiAccessKeys({ viewer: owner(tenant.id) })
    const listed = keys.find((key) => key.id === minted.id)
    expect(listed).toMatchObject({ scopes: ['customers:read'], businessIds: [business.id] })
    expect(listed.expiresAt.toISOString()).toBe(minted.expiresAt)
    expect(listed).not.toHaveProperty('keyHash')
    expect(listed).not.toHaveProperty('scopesJson')
  })
})

describe('FR-317 guards against older or stray readers', () => {
  it('is not findable by the plain key hash that an earlier release looks up', async () => {
    // A rolled-back image ignores scopes and expiry, so it must not match the row.
    const minted = await mint()
    const plain = createHash('sha256').update(minted.key, 'utf8').digest('hex')
    expect(await prisma.apiAccessKey.findUnique({ where: { keyHash: plain } })).toBeNull()
    const next = await rotateServiceCredential(minted.id, { viewer: owner(tenant.id), now: NOW })
    const nextPlain = createHash('sha256').update(next.key, 'utf8').digest('hex')
    expect(await prisma.apiAccessKey.findUnique({ where: { keyHash: nextPlain } })).toBeNull()
  })

  it('is refused by the plan-import recheck even if presented as an Enterprise viewer', async () => {
    const minted = await mint()
    const forged = { isApiAccess: true, tenantId: tenant.id, serviceAccountId: minted.id }
    await expect(resolvePipelineImportViewer(prisma, { businessId: business.id }, forged))
      .rejects.toMatchObject({ status: 404 })
  })

  it('audits the successor grant on rotation and the Tenant on revocation', async () => {
    const old = await mint()
    const expiresAt = later(90 * DAY).toISOString()
    await rotateServiceCredential(old.id, { viewer: owner(tenant.id), expiresAt, now: NOW })
    const rotated = await prisma.auditEvent.findFirst({ where: { entityId: old.id, action: 'API_ACCESS_KEY_ROTATED' } })
    expect(rotated.payloadJson).toContain(expiresAt)
    expect(rotated.payloadJson).toContain('customers:read')

    await revokeApiAccessKey(old.id, { viewer: owner(tenant.id) })
    const revoked = await prisma.auditEvent.findFirst({ where: { entityId: old.id, action: 'API_ACCESS_KEY_REVOKED' } })
    expect(revoked.tenantId).toBe(tenant.id)
  })
})
