// @req FR-155 — the lot expiry a receipt may carry: stored on a new lot, filled
//   on an undated one, refused when it contradicts, and read by FEFO.
// @spec BR-012; SEC-001
// @tested tests/integration/fr155-receipt-lot-expiry.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createPortfolio, createTenant, createBusiness } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { createCategory, createProduct, createProductMaster } from '@/modules/inventory/application/inventory-catalog-service'
import { createLot, recordMovement } from '@/modules/inventory/application/inventory-stock-service'

const DOMAINS = ['projects', 'platform', 'inventory']
let business, owner, master
let sequence = 0
const b = () => business.id

const lotSku = () => createProduct({ businessId: b(), code: `EXP-${++sequence}`, productMasterId: master.id, trackingMode: 'LOT' }, { viewer: owner })
const receive = (product, extra) => recordMovement({ businessId: b(), productId: product.id, kind: 'RECEIPT', quantity: 5, lotCode: 'L1', ...extra }, { viewer: owner })
const lotOf = (product, code = 'L1') => prisma.productLot.findUnique({ where: { productId_code: { productId: product.id, code } } })
const expiryAudits = (lotId) => prisma.auditEvent.findMany({ where: { entityType: 'PRODUCT_LOT', entityId: lotId, action: 'PRODUCT_LOT_EXPIRY_SET' } })

describe('FR-155 lot expiry on a receipt', () => {
  beforeAll(async () => {
    const portfolio = await createPortfolio({ code: 'PF-INV-EXP', name: 'Expiry Group' })
    const tenant = await createTenant({ portfolioId: portfolio.id, code: 'TNT-INV-EXP', name: 'Expiry Tenant' })
    business = await createBusiness({ tenantId: tenant.id, code: 'BUS-INV-EXP', name: 'Expiry Business' })
    owner = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id], visibleDomains: DOMAINS })
    const category = await createCategory({ businessId: b(), code: 'expiry', nameTh: 'หมดอายุ', nameEn: 'Expiry' }, { viewer: owner })
    master = await createProductMaster({ businessId: b(), code: 'PM-EXP', categoryId: category.id, nameTh: 'นม', nameEn: 'Milk' }, { viewer: owner })
  })

  it('creates the lot with the given date and audits it on the movement', async () => {
    const sku = await lotSku()
    const result = await receive(sku, { expiresAt: '2027-01-05' })
    expect((await lotOf(sku)).expiresAt.toISOString()).toBe('2027-01-05T00:00:00.000Z')
    const audit = await prisma.auditEvent.findFirst({ where: { entityType: 'STOCK_MOVEMENT', entityId: result.movements[0].id } })
    expect(JSON.parse(audit.payloadJson).expiresAt).toBe('2027-01-05T00:00:00.000Z')
  })

  it('fills an existing undated lot and records before and after', async () => {
    const sku = await lotSku()
    await receive(sku)
    await receive(sku, { expiresAt: '2027-02-01' })
    const lot = await lotOf(sku)
    expect(lot).toMatchObject({ receivedQty: 10 })
    expect(lot.expiresAt.toISOString()).toBe('2027-02-01T00:00:00.000Z')
    const audits = await expiryAudits(lot.id)
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].payloadJson)).toMatchObject({ previous: null, expiresAt: '2027-02-01T00:00:00.000Z' })
  })

  it('accepts the same day without touching the stored value', async () => {
    const sku = await lotSku()
    await createLot({ businessId: b(), productId: sku.id, code: 'L1', expiresAt: '2027-03-01T12:00:00Z' }, { viewer: owner })
    await receive(sku, { expiresAt: '2027-03-01' })
    const lot = await lotOf(sku)
    expect(lot.expiresAt.toISOString()).toBe('2027-03-01T12:00:00.000Z')
    expect(await expiryAudits(lot.id)).toHaveLength(0)
  })

  it('refuses a different date and writes nothing', async () => {
    const sku = await lotSku()
    await receive(sku, { expiresAt: '2027-04-01' })
    const before = await lotOf(sku)
    await expect(receive(sku, { expiresAt: '2027-04-02' })).rejects.toMatchObject({ status: 409, message: 'PRODUCT_LOT_EXPIRY_CONFLICT' })
    expect(await lotOf(sku)).toEqual(before)
    expect(await prisma.stockMovement.count({ where: { productId: sku.id } })).toBe(1)
  })

  it('leaves a receipt without the field exactly as before', async () => {
    const sku = await lotSku()
    await receive(sku, { expiresAt: '2027-05-01' })
    await receive(sku)
    expect((await lotOf(sku)).expiresAt.toISOString()).toBe('2027-05-01T00:00:00.000Z')
  })

  it('takes the date only on a receipt that names a lot code', async () => {
    const sku = await lotSku()
    await receive(sku)
    const lot = await lotOf(sku)
    const refused = [
      { kind: 'ISSUE', quantity: 1, lotCode: 'L1' },
      { kind: 'ADJUSTMENT', quantity: 1, lotCode: 'L1' },
      { kind: 'RECEIPT', quantity: 1 },
      { kind: 'RECEIPT', quantity: 1, lotId: lot.id },
      { kind: 'RECEIPT', quantity: 1, lotId: lot.id, lotCode: 'L1' },
    ]
    for (const input of refused) {
      await expect(recordMovement({ businessId: b(), productId: sku.id, expiresAt: '2027-06-01', ...input }, { viewer: owner })).rejects.toThrow(/expiresAt is accepted only/)
    }
    await expect(receive(sku, { expiresAt: 'not-a-date' })).rejects.toThrow(/expiresAt|date/i)
    expect(await prisma.stockMovement.count({ where: { productId: sku.id } })).toBe(1)
  })

  it('refuses a fill that precedes the lot manufacture date, writing nothing', async () => {
    const sku = await lotSku()
    await createLot({ businessId: b(), productId: sku.id, code: 'L1', manufacturedAt: '2027-01-01' }, { viewer: owner })
    await expect(receive(sku, { expiresAt: '2026-12-01' })).rejects.toMatchObject({ message: 'PRODUCT_LOT_EXPIRY_BEFORE_MANUFACTURE' })
    expect((await lotOf(sku)).expiresAt).toBeNull()
    expect(await prisma.stockMovement.count({ where: { productId: sku.id } })).toBe(0)
  })

  it('is what FEFO reads: the earlier dated lot is consumed first', async () => {
    const sku = await lotSku()
    await receive(sku, { lotCode: 'UNDATED' })
    await receive(sku, { lotCode: 'LATE', expiresAt: '2028-01-01' })
    await receive(sku, { lotCode: 'SOON', expiresAt: '2027-07-01' })
    const issued = await recordMovement({ businessId: b(), productId: sku.id, kind: 'ISSUE', quantity: 7 }, { viewer: owner })
    const soon = await lotOf(sku, 'SOON')
    const late = await lotOf(sku, 'LATE')
    expect(issued.allocations).toEqual([{ lotId: soon.id, qty: 5 }, { lotId: late.id, qty: 2 }])
  })
})
