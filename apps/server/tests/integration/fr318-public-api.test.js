import { readdirSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import prisma from '@/lib/db'
import { createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { mintApiAccessKey, revokeApiAccessKey } from '@/modules/identity/api-access-auth'
import { GET as listBusinesses } from '@/app/api/v1/businesses/route'
import { GET as openApi } from '@/app/api/v1/openapi.json/route'
import * as unknownV1 from '@/app/api/v1/[...path]/route'

// @req FR-318 — the versioned public surface: off by default, one error envelope
// with stable codes, cursor pagination, its own OpenAPI document checked against
// the routes, and one read-only route answering only for the credential's
// Businesses.
// @spec SEC-001, ADR-133
// @tested tests/integration/fr318-public-api.test.js

const DAY = 24 * 60 * 60 * 1000

let tenant, otherTenant, boundA, boundB, inactive, unbound, foreign, key

const owner = () =>
  makeViewer({ role: 'OWNER', visibleBusinessIds: [], ownedBusinessIds: [], ownedTenantIds: [tenant.id] })

const mint = (overrides = {}) => mintApiAccessKey({
  label: 'public-api',
  tenantId: tenant.id,
  viewer: owner(),
  scopes: ['businesses:read'],
  businessIds: [boundA.id, boundB.id, inactive.id],
  expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
  ...overrides,
})

const call = (token, query = '') => listBusinesses(new Request(
  `http://localhost/api/v1/businesses${query}`,
  token ? { headers: { authorization: `Bearer ${token}` } } : undefined,
))

async function expectRefusal(response, status, code) {
  expect(response.status).toBe(status)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const body = await response.json()
  expect(body).toEqual({ code, message: expect.any(String), requestId: expect.any(String), retryable: status >= 500 })
  expect(response.headers.get('x-request-id')).toBe(body.requestId)
}

beforeAll(async () => {
  const pf = await createPortfolio({ name: 'Public API Group', code: 'PF-PAPI' })
  tenant = await createTenant({ portfolioId: pf.id, name: 'Public API Tenant', code: 'TNT-PAPI' })
  otherTenant = await createTenant({ portfolioId: pf.id, name: 'Other API Tenant', code: 'TNT-PAPI-2' })
  boundA = await createBusiness({ tenantId: tenant.id, name: 'Bound A', code: 'BIZ-PAPI-A' })
  boundB = await createBusiness({ tenantId: tenant.id, name: 'Bound B', code: 'BIZ-PAPI-B' })
  inactive = await createBusiness({ tenantId: tenant.id, name: 'Closed', code: 'BIZ-PAPI-C' })
  await prisma.business.update({ where: { id: inactive.id }, data: { status: 'ARCHIVED' } })
  unbound = await createBusiness({ tenantId: tenant.id, name: 'Unbound', code: 'BIZ-PAPI-D' })
  foreign = await createBusiness({ tenantId: otherTenant.id, name: 'Foreign', code: 'BIZ-PAPI-E' })
  key = (await mint()).key
})

beforeEach(() => vi.stubEnv('ZURI_PUBLIC_API_ENABLED', 'true'))
afterEach(() => vi.unstubAllEnvs())

describe('FR-318 the public surface is off by default', () => {
  it.each([undefined, '', 'false', '1'])('answers 404 when the switch is %s', async (value) => {
    vi.stubEnv('ZURI_PUBLIC_API_ENABLED', value)
    await expectRefusal(await call(key), 404, 'NOT_FOUND')
    await expectRefusal(await openApi(), 404, 'NOT_FOUND')
  })
})

describe('FR-318 reading the credential Businesses', () => {
  it('returns only the bound, active Businesses with the published fields', async () => {
    const response = await call(key)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-request-id')).toBeTruthy()

    const body = await response.json()
    const expected = [boundA, boundB]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map(({ id, code, name }) => ({ id, code, name }))
    expect(body).toEqual({ data: expected, nextCursor: null })
  })

  it('never returns a Business of another Tenant, even if the stored binding names one', async () => {
    const minted = await mint({ businessIds: [boundA.id] })
    await prisma.apiAccessKey.update({
      where: { id: minted.id },
      data: { businessIdsJson: JSON.stringify([boundA.id, foreign.id]) },
    })
    const body = await (await call(minted.key)).json()
    expect(body.data.map((row) => row.id)).toEqual([boundA.id])
  })

  it('pages with an opaque cursor until there is no more', async () => {
    const first = await (await call(key, '?limit=1')).json()
    expect(first.data).toHaveLength(1)
    expect(first.nextCursor).toEqual(expect.any(String))
    expect(first.nextCursor).not.toContain(first.data[0].id)

    const second = await (await call(key, `?limit=1&cursor=${first.nextCursor}`)).json()
    expect(second.data).toHaveLength(1)
    expect(second.data[0].id > first.data[0].id).toBe(true)
    expect(second.nextCursor).toBeNull()
  })

  it.each(['?limit=0', '?limit=201', '?limit=ten', '?limt=1'])('refuses %s', async (query) => {
    await expectRefusal(await call(key, query), 400, 'VALIDATION_FAILED')
  })

  it.each(['?cursor=', '?cursor=not-a-cursor', `?cursor=${Buffer.from('{"v":2,"after":"x"}').toString('base64url')}`])(
    'refuses %s',
    async (query) => {
      await expectRefusal(await call(key, query), 400, 'INVALID_CURSOR')
    },
  )
})

describe('FR-318 refusal by default', () => {
  it('asks for a credential when none or an unknown one is sent', async () => {
    const missing = await call(null)
    expect(missing.headers.get('www-authenticate')).toBe('Bearer')
    await expectRefusal(missing, 401, 'UNAUTHENTICATED')
    await expectRefusal(await call('apik_not-a-real-key'), 401, 'UNAUTHENTICATED')
  })

  it('refuses an Enterprise API key', async () => {
    const enterprise = await mintApiAccessKey({ label: 'enterprise', tenantId: tenant.id, viewer: owner() })
    await expectRefusal(await call(enterprise.key), 401, 'UNAUTHENTICATED')
  })

  it('refuses a revoked credential', async () => {
    const minted = await mint()
    await revokeApiAccessKey(minted.id, { viewer: owner() })
    await expectRefusal(await call(minted.key), 401, 'UNAUTHENTICATED')
  })

  it.each(['SUSPENDED', 'ARCHIVED'])('refuses a credential whose Tenant is %s', async (status) => {
    await prisma.tenant.update({ where: { id: tenant.id }, data: { status } })
    try {
      await expectRefusal(await call(key), 401, 'UNAUTHENTICATED')
    } finally {
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: 'ACTIVE' } })
    }
  })

  it('refuses a credential without the route scope', async () => {
    const minted = await mint({ scopes: ['stock:read'] })
    await expectRefusal(await call(minted.key), 403, 'SCOPE_DENIED')
  })

  it('hides an unexpected failure behind INTERNAL_ERROR', async () => {
    const spy = vi.spyOn(prisma.business, 'findMany').mockRejectedValueOnce(new Error('secret table detail'))
    const response = await call(key)
    spy.mockRestore()
    const text = await response.clone().text()
    await expectRefusal(response, 500, 'INTERNAL_ERROR')
    expect(text).not.toContain('secret table detail')
  })

  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('answers %s on an unknown v1 path in the envelope', async (method) => {
    await expectRefusal(await unknownV1[method](), 404, 'NOT_FOUND')
  })
})

describe('FR-318 the published contract', () => {
  const root = path.resolve(__dirname, '../../src/app/api/v1')
  const routeFiles = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) return routeFiles(absolute)
    return entry.name === 'route.js' ? [path.relative(root, directory).split(path.sep).join('/')] : []
  })

  it('describes exactly the routes that exist, besides itself and the not-found fallback', async () => {
    const doc = await (await openApi()).json()
    const published = routeFiles(root)
      .filter((route) => !['openapi.json', '[...path]'].includes(route))
      .map((route) => `/api/v1/${route}`.replace(/\[([^\]]+)\]/g, '{$1}'))
    expect(Object.keys(doc.paths).sort()).toEqual(published.sort())
    expect(Object.keys(doc.paths['/api/v1/businesses'])).toEqual(['get'])
  })

  it('names the scope, the credential, the parameters and every refusal', async () => {
    const doc = await (await openApi()).json()
    const operation = doc.paths['/api/v1/businesses'].get
    expect(doc.openapi).toBe('3.0.3')
    expect(doc.components.securitySchemes.ServiceCredential).toMatchObject({ type: 'http', scheme: 'bearer' })
    expect(operation.security).toEqual([{ ServiceCredential: [] }])
    expect(operation['x-zuri-scope']).toBe('businesses:read')
    expect(operation.parameters.map((parameter) => parameter.name).sort()).toEqual(['cursor', 'limit'])
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '400', '401', '403', '404', '429', '500'])
    const business = doc.components.schemas.Business
    expect(Object.keys(business.properties).sort()).toEqual(['code', 'id', 'name'])
  })
})
