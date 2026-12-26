// @req FR-308, FR-309, FR-310 — the HTTP boundary: preset, resources,
//   reservations, queue and the unauthenticated display and ticket routes.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'

let current
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer: async () => current }))

const capability = await import('@/app/api/businesses/[id]/capabilities/route')
const preset = await import('@/app/api/businesses/[id]/preset/route')
const resources = await import('@/app/api/booking/resources/route')
const reservations = await import('@/app/api/booking/reservations/route')
const tickets = await import('@/app/api/booking/queue-tickets/route')
const ticket = await import('@/app/api/booking/queue-tickets/[id]/route')
const displays = await import('@/app/api/booking/displays/route')
const pair = await import('@/app/api/display/pair/route')
const board = await import('@/app/api/display/queue/route')
const place = await import('@/app/api/display/ticket/route')

let business, branch, owner
const BASE = 'http://localhost/api'
const send = (method, body, headers = {}) => new Request(BASE, {
  method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
})
const get = (query = {}, headers = {}) => new Request(`${BASE}?${new URLSearchParams(query)}`, { headers })
const params = (id) => ({ params: { id } })
const json = async (promise) => { const response = await promise; return { status: response.status, body: await response.json(), headers: response.headers } }

beforeAll(async () => {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const portfolio = await createPortfolio({ name: `BKR ${suffix}`, code: `PF-BKR-${suffix}` })
  const tenant = await createTenant({ portfolioId: portfolio.id, name: `BKR T ${suffix}`, code: `TNT-BKR-${suffix}` })
  business = await createBusiness({ tenantId: tenant.id, name: `BKR Biz ${suffix}`, code: `BUS-BKR-${suffix}` })
  branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `BKR Br ${suffix}`, code: `BR-BKR-${suffix}` })
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id] })
  current = owner
})

describe('booking routes', () => {
  it('turns built modules on, and the preset turns on the rest', async () => {
    const where = { businessId: business.id, branchId: branch.id }
    expect((await json(resources.GET(get(where)))).body).toMatchObject({ error: 'MODULE_DISABLED' })
    let version = business.version
    for (const key of ['reservations', 'walkInQueue']) {
      const changed = await json(capability.PATCH(send('PATCH', { version, capability: key, enabled: true }), params(business.id)))
      expect(changed.status).toBe(200)
      version = changed.body.version
    }
    // All three modules ship built (FR-311), so the preset now succeeds.
    const applied = await json(preset.POST(send('POST', { version, preset: 'restaurant' }), params(business.id)))
    expect(applied.status).toBe(200)
    expect((await json(resources.GET(get(where)))).status).toBe(200)
  })

  it('books a table and refuses the same table twice', async () => {
    const table = await json(resources.POST(send('POST', { businessId: business.id, branchId: branch.id, code: 'T1', name: 'T1', kind: 'TABLE', seatsPerUnit: 4 })))
    expect(table.status).toBe(200)
    const body = {
      businessId: business.id, branchId: branch.id, contactName: 'Nid', partySize: 2,
      startAt: '2026-12-28T11:00:00.000Z', endAt: '2026-12-28T13:00:00.000Z', items: [{ resourceId: table.body.id }],
    }
    expect((await json(reservations.POST(send('POST', body)))).status).toBe(200)
    expect(await json(reservations.POST(send('POST', body)))).toMatchObject({ status: 409, body: { error: 'RESOURCE_UNAVAILABLE' } })
    expect((await json(reservations.POST(send('POST', { ...body, extra: 1 })))).status).toBe(400)
    current = ownsElsewhere()
    expect((await json(reservations.GET(get({ businessId: business.id, branchId: branch.id, from: body.startAt, to: body.endAt })))).status).toBe(404)
    current = owner
  })

  it('runs a queue through to a paired display that carries numbers only', async () => {
    const issued = await json(tickets.POST(send('POST', { businessId: business.id, branchId: branch.id, partySize: 3, callingName: 'SecretName', phone: '0899999999' })))
    expect(issued.status).toBe(200)
    await ticket.PATCH(send('PATCH', { version: issued.body.version, status: 'CALLED' }), params(issued.body.id))
    const device = await json(displays.POST(send('POST', { businessId: business.id, branchId: branch.id, name: 'TV' })))
    current = null // from here no session exists
    const paired = await json(pair.POST(send('POST', { code: device.body.pairingCode })))
    expect(paired.status).toBe(200)
    expect(paired.headers.get('cache-control')).toBe('no-store')
    const shown = await json(board.GET(get({}, { authorization: `Bearer ${paired.body.token}` })))
    expect(shown).toMatchObject({ status: 200, body: { current: issued.body.number, recent: [] } })
    expect(Object.keys(shown.body).sort()).toEqual(['current', 'recent', 'updatedAt'])
    expect(JSON.stringify(shown.body)).not.toMatch(/SecretName|0899999999/)
    expect((await json(board.GET(get()))).status).toBe(401)
    const own = await json(place.GET(get({}, { authorization: `Bearer ${issued.body.publicToken}` })))
    expect(Object.keys(own.body).sort()).toEqual(['ahead', 'current', 'number', 'status', 'updatedAt'])
    expect((await json(place.GET(get({}, { authorization: `Bearer ${paired.body.token}` })))).status).toBe(404)
    current = owner
  })
})
