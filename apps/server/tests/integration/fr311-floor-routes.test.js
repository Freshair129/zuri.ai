import { beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'

const session = vi.hoisted(() => ({ viewer: null }))
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer: async () => session.viewer }))

import { GET as floorGET } from '@/app/api/restaurant/floor/route'
import { GET as planGET } from '@/app/api/restaurant/floor-plan/route'
import { DELETE as draftDELETE, POST as draftPOST, PUT as draftPUT } from '@/app/api/restaurant/floor-plan/draft/route'
import { POST as publishPOST } from '@/app/api/restaurant/floor-plan/publish/route'
import { POST as sessionPOST } from '@/app/api/restaurant/sessions/route'
import { PATCH as sessionPATCH } from '@/app/api/restaurant/sessions/[id]/route'
import { GET as staffGET, POST as staffPOST } from '@/app/api/restaurant/staff/route'
import { DELETE as staffDELETE } from '@/app/api/restaurant/staff/[id]/route'

// @req FR-311, FR-312, FR-314 — the floor plan API: thin handlers, gated by the
//   viewer's Business scope and the tableService module.
// @spec SEC-001, SDD-008
// @tested tests/integration/fr311-floor-routes.test.js

let scope, owner

beforeAll(async () => {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const portfolio = await createPortfolio({ name: `FR311R ${suffix}`, code: `PF-R311-${suffix}` })
  const tenant = await createTenant({ portfolioId: portfolio.id, name: `FR311R ${suffix}`, code: `TNT-R311-${suffix}` })
  const business = await createBusiness({ tenantId: tenant.id, name: `FR311R ${suffix}`, code: `BUS-R311-${suffix}` })
  const branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: 'Br', code: `BR-R311-${suffix}` })
  await prisma.business.update({ where: { id: business.id }, data: { capabilitiesJson: '{"tableService":true}' } })
  scope = { businessId: business.id, branchId: branch.id }
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id] })
})

const url = (path) => `http://localhost/api/restaurant/${path}?businessId=${scope.businessId}&branchId=${scope.branchId}`
const get = (handler, path) => handler(new Request(url(path)))
const send = (handler, body, params) => handler(new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }), { params })

describe('restaurant floor API', () => {
  it('walks draft, publish, seat, close and staff, and hides another Business', async () => {
    session.viewer = owner
    const draft = await (await send(draftPOST, scope)).json()
    const doc = { ...draft.doc, elements: [{ key: 't', floorKey: 'f1', layerKey: 'furniture', type: 'TABLE', label: 'A1', x: 100, y: 100, w: 70, h: 70, rotation: 0, style: { seats: 2 } }] }
    const saved = await (await send(draftPUT, { ...scope, version: draft.version, doc })).json()
    expect(saved.version).toBe(2)
    expect((await (await get(planGET, 'floor-plan')).json()).check.errors).toEqual([])
    expect((await send(draftPUT, { ...scope, version: draft.version, doc })).status).toBe(409)
    expect((await send(draftPUT, { ...scope, version: 2, doc: { ...doc, elements: [{ key: 'x' }] } })).status).toBe(400)
    expect((await send(publishPOST, { ...scope, version: 2 })).status).toBe(200)

    const view = await (await get(floorGET, 'floor')).json()
    const table = view.resources[0]
    const opened = await (await send(sessionPOST, { ...scope, items: [{ resourceId: table.id }], partySize: 2 })).json()
    expect(opened.status).toBe('OPEN')
    const closed = await (await send(sessionPATCH, { version: opened.version, action: 'close' }, { id: opened.id })).json()
    expect(closed.status).toBe('CLEARING')

    expect((await (await get(staffGET, 'staff')).json()).assignable).toEqual([])
    expect((await send(staffPOST, { ...scope, resourceId: table.id, personId: 'nobody', startAt: '2026-12-28T10:00:00+07:00', endAt: '2026-12-28T17:00:00+07:00' })).status).toBe(422)
    expect((await send(staffDELETE, {}, { id: 'missing' })).status).toBe(404)

    session.viewer = ownsElsewhere()
    for (const response of [await get(floorGET, 'floor'), await get(planGET, 'floor-plan'), await get(staffGET, 'staff')]) {
      expect(response.status).toBe(404)
    }
    for (const response of [await send(draftPOST, scope), await send(draftDELETE, { ...scope, version: 1 }), await send(sessionPOST, { ...scope, items: [{ resourceId: table.id }], partySize: 1 })]) {
      expect(response.status).toBe(404)
    }
  })
})
