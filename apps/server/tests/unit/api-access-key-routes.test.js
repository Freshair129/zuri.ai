// @req FR-106 — the mint and revoke routes resolve a trusted viewer before the
// service; the raw key appears only in the authenticated mint response.
// @spec SEC-006, SEC-008
// @tested tests/unit/api-access-key-routes.test.js
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeViewer } from '../factories/viewer'

const { listApiAccessKeys, mintApiAccessKey, revokeApiAccessKey, rotateServiceCredential, resolveRequestViewer } = vi.hoisted(() => ({
  listApiAccessKeys: vi.fn(),
  mintApiAccessKey: vi.fn(),
  revokeApiAccessKey: vi.fn(),
  rotateServiceCredential: vi.fn(),
  resolveRequestViewer: vi.fn(),
}))

vi.mock('@/modules/identity/api-access-auth', async (importOriginal) => ({
  ...(await importOriginal()),
  listApiAccessKeys,
  mintApiAccessKey,
  revokeApiAccessKey,
  rotateServiceCredential,
}))
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer }))

const { GET: LIST, POST: MINT } = await import('@/app/api/platform/api-access-keys/route')
const { DELETE: REVOKE } = await import('@/app/api/platform/api-access-keys/[id]/route')
const { POST: ROTATE } = await import('@/app/api/platform/api-access-keys/[id]/rotate/route')

const viewer = makeViewer({ role: 'OWNER', visibleBusinessIds: [], ownedBusinessIds: [], ownedTenantIds: ['tnt-1'] })

const send = (handler, method, url, body, context) => handler(new Request(url, {
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
}), context)

beforeEach(() => {
  vi.clearAllMocks()
  resolveRequestViewer.mockResolvedValue(viewer)
})

describe('POST /api/platform/api-access-keys', () => {
  it('resolves the viewer and delegates to the service', async () => {
    mintApiAccessKey.mockResolvedValue({ id: 'apik-1', key: 'apik_raw', label: 'erp', tenantId: 'tnt-1' })
    const res = await send(MINT, 'POST', 'http://local/api/platform/api-access-keys', { label: 'erp', tenantId: 'tnt-1' })
    expect(mintApiAccessKey).toHaveBeenCalledWith({ label: 'erp', tenantId: 'tnt-1', viewer })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ key: 'apik_raw' })
  })

  it('never calls the service for an unauthenticated caller', async () => {
    resolveRequestViewer.mockRejectedValue(Object.assign(new Error('AUTH_REQUIRED'), { status: 401 }))
    const res = await send(MINT, 'POST', 'http://local/api/platform/api-access-keys', { label: 'erp', tenantId: 'tnt-1' })
    expect(res.status).toBe(401)
    expect(mintApiAccessKey).not.toHaveBeenCalled()
  })

  it('carries the service refusal status through', async () => {
    mintApiAccessKey.mockRejectedValue(Object.assign(new Error('denied'), { status: 403 }))
    const res = await send(MINT, 'POST', 'http://local/api/platform/api-access-keys', { label: 'erp', tenantId: 'tnt-1' })
    expect(res.status).toBe(403)
  })
})

// @req FR-106 — the listing route exists so `revokeApiAccessKey` is reachable
// from the console rather than only from an id somebody wrote down at mint time
// (D2-domain-identity-22). Like its siblings it resolves the trusted viewer
// first and hands the service nothing else — the scope of the listing is the
// service's decision, never the request's.
describe('GET /api/platform/api-access-keys', () => {
  it('resolves the viewer and delegates the scoping decision to the service', async () => {
    listApiAccessKeys.mockResolvedValue({ tenants: [{ id: 'tnt-1', code: 'TNT-1', name: 'T' }], keys: [] })
    const res = await send(LIST, 'GET', 'http://local/api/platform/api-access-keys', undefined)
    expect(listApiAccessKeys).toHaveBeenCalledWith({ viewer })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({ keys: [] })
  })

  it('never calls the service for an unauthenticated caller', async () => {
    resolveRequestViewer.mockRejectedValue(Object.assign(new Error('AUTH_REQUIRED'), { status: 401 }))
    const res = await send(LIST, 'GET', 'http://local/api/platform/api-access-keys', undefined)
    expect(res.status).toBe(401)
    expect(listApiAccessKeys).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/platform/api-access-keys/{id}', () => {
  it('resolves the viewer and delegates to the service with the path id', async () => {
    revokeApiAccessKey.mockResolvedValue({ id: 'apik-1', revoked: true })
    const res = await send(REVOKE, 'DELETE', 'http://local/api/platform/api-access-keys/apik-1', { reason: 'rotated' }, { params: { id: 'apik-1' } })
    expect(revokeApiAccessKey).toHaveBeenCalledWith('apik-1', { reason: 'rotated', viewer })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ id: 'apik-1', revoked: true })
  })

  it('defaults the reason when the request has no body', async () => {
    revokeApiAccessKey.mockResolvedValue({ id: 'apik-1', revoked: true })
    const res = await send(REVOKE, 'DELETE', 'http://local/api/platform/api-access-keys/apik-1', undefined, { params: { id: 'apik-1' } })
    expect(revokeApiAccessKey).toHaveBeenCalledWith('apik-1', { reason: 'REVOKED', viewer })
    expect(res.status).toBe(200)
  })

  it('never calls the service for an unauthenticated caller', async () => {
    resolveRequestViewer.mockRejectedValue(Object.assign(new Error('AUTH_REQUIRED'), { status: 401 }))
    const res = await send(REVOKE, 'DELETE', 'http://local/api/platform/api-access-keys/apik-1', undefined, { params: { id: 'apik-1' } })
    expect(res.status).toBe(401)
    expect(revokeApiAccessKey).not.toHaveBeenCalled()
  })
})

// @req FR-317 — the grant fields reach the service from the body; rotation takes
// its id from the path and its authority from the resolved viewer.
describe('FR-317 service credential routes', () => {
  it('passes the grant to mint', async () => {
    mintApiAccessKey.mockResolvedValue({ id: 'apik-2' })
    const grant = { scopes: ['stock:read'], businessIds: ['b-1'], expiresAt: '2027-06-01T00:00:00.000Z' }
    await send(MINT, 'POST', 'http://local/api/platform/api-access-keys', { label: 'svc', tenantId: 'tnt-1', ...grant })
    expect(mintApiAccessKey).toHaveBeenCalledWith({ label: 'svc', tenantId: 'tnt-1', viewer, ...grant })
  })

  it('rotates by path id', async () => {
    rotateServiceCredential.mockResolvedValue({ id: 'apik-3', key: 'apik_new' })
    const res = await send(ROTATE, 'POST', 'http://local/api/platform/api-access-keys/apik-2/rotate', { overlapHours: 1 }, { params: { id: 'apik-2' } })
    expect(rotateServiceCredential).toHaveBeenCalledWith('apik-2', { viewer, overlapHours: 1, expiresAt: undefined })
    expect(res.status).toBe(200)
  })

  it('never rotates for an unauthenticated caller', async () => {
    resolveRequestViewer.mockRejectedValue(Object.assign(new Error('AUTH_REQUIRED'), { status: 401 }))
    const res = await send(ROTATE, 'POST', 'http://local/api/platform/api-access-keys/apik-2/rotate', {}, { params: { id: 'apik-2' } })
    expect(res.status).toBe(401)
    expect(rotateServiceCredential).not.toHaveBeenCalled()
  })
})

describe('POST /api/platform/api-access-keys body', () => {
  it.each(['scope', 'businessId', 'expires_at'])('refuses the unknown field %s instead of minting a Tenant-wide key', async (field) => {
    const res = await send(MINT, 'POST', 'http://local/api/platform/api-access-keys', { label: 'svc', tenantId: 'tnt-1', [field]: 'x' })
    expect(res.status).toBe(400)
    expect(mintApiAccessKey).not.toHaveBeenCalled()
  })
})
