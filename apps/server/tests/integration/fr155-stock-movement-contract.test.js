// @req FR-155 — the request and response contract of POST
//   /api/inventory/stock-movements, pinned for the callers that already exist.
// @spec SDD-008, SEC-001
// @tested tests/integration/fr155-stock-movement-contract.test.js
import { beforeAll, describe, expect, it, vi } from 'vitest'

const resolveRequestViewer = vi.hoisted(() => vi.fn())
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer }))

import prisma from '@/lib/db'
import { POST } from '@/app/api/inventory/stock-movements/route'
import { createPortfolio, createTenant, createBusiness } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { createCategory, createProduct, createProductMaster } from '@/modules/inventory/application/inventory-catalog-service'

const DOMAINS = ['projects', 'platform', 'inventory']
let business, plain, lotted

const post = async (body) => {
  const response = await POST(new Request('http://test/api/inventory/stock-movements', { method: 'POST', body: JSON.stringify(body) }))
  return { status: response.status, body: await response.json() }
}
const RESPONSE_KEYS = ['allocations', 'costSatang', 'kind', 'lotId', 'movements', 'onHandAfter', 'onHandBefore', 'productId', 'quantity', 'unitConversion']

describe('FR-155 stock movement route contract', () => {
  beforeAll(async () => {
    const portfolio = await createPortfolio({ code: 'PF-INV-CON', name: 'Contract Group' })
    const tenant = await createTenant({ portfolioId: portfolio.id, code: 'TNT-INV-CON', name: 'Contract Tenant' })
    business = await createBusiness({ tenantId: tenant.id, code: 'BUS-INV-CON', name: 'Contract Business' })
    const owner = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id], visibleDomains: DOMAINS })
    resolveRequestViewer.mockResolvedValue(owner)
    const category = await createCategory({ businessId: business.id, code: 'contract', nameTh: 'สัญญา', nameEn: 'Contract' }, { viewer: owner })
    const master = await createProductMaster({ businessId: business.id, code: 'PM-CON', categoryId: category.id, nameTh: 'สินค้า', nameEn: 'Item' }, { viewer: owner })
    plain = await createProduct({ businessId: business.id, code: 'CON-PLAIN', productMasterId: master.id }, { viewer: owner })
    lotted = await createProduct({ businessId: business.id, code: 'CON-LOT', productMasterId: master.id, trackingMode: 'LOT' }, { viewer: owner })
  })

  it('answers a plain receipt with the movement shape', async () => {
    const { status, body } = await post({ businessId: business.id, productId: plain.id, kind: 'RECEIPT', quantity: 5, reference: 'PO-9' })
    expect(status).toBe(200)
    expect(Object.keys(body).sort()).toEqual(RESPONSE_KEYS)
    expect(body).toMatchObject({ kind: 'RECEIPT', quantity: 5, onHandBefore: 0, onHandAfter: 5, lotId: null, unitConversion: null })
  })

  it('creates an undated lot for a lot receipt that names a new code', async () => {
    const { status, body } = await post({ businessId: business.id, productId: lotted.id, kind: 'RECEIPT', quantity: 3, lotCode: 'CON-1' })
    expect(status).toBe(200)
    const lot = await prisma.productLot.findUnique({ where: { id: body.lotId } })
    expect(lot).toMatchObject({ code: 'CON-1', expiresAt: null, receivedQty: 3 })
    const audit = await prisma.auditEvent.findFirst({ where: { entityType: 'STOCK_MOVEMENT', entityId: body.movements[0].id } })
    expect(JSON.parse(audit.payloadJson)).not.toHaveProperty('expiresAt')
  })

  it('takes an optional expiresAt on a lot receipt and keeps the response shape', async () => {
    const { status, body } = await post({ businessId: business.id, productId: lotted.id, kind: 'RECEIPT', quantity: 2, lotCode: 'CON-DATED', expiresAt: '2027-03-05' })
    expect(status).toBe(200)
    expect(Object.keys(body).sort()).toEqual(RESPONSE_KEYS)
    const lot = await prisma.productLot.findUnique({ where: { id: body.lotId } })
    expect(lot.expiresAt.toISOString()).toBe('2027-03-05T00:00:00.000Z')
  })

  it('refuses expiresAt anywhere but a receipt that names a lotCode', async () => {
    const { status, body } = await post({ businessId: business.id, productId: plain.id, kind: 'RECEIPT', quantity: 1, expiresAt: '2027-03-05' })
    expect(status).toBe(400)
    expect(body.issues.join(' ')).toContain('expiresAt is accepted only on a RECEIPT that names a lotCode')
  })

  it('refuses a field it does not declare with a 400 that names it', async () => {
    const { status, body } = await post({ businessId: business.id, productId: plain.id, kind: 'RECEIPT', quantity: 1, colour: 'red' })
    expect(status).toBe(400)
    expect(body.error).toBe('Validation failed')
    expect(body.issues.join(' ')).toContain('colour')
  })
})
