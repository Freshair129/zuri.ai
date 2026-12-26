// @req FR-183 — real SQLite coverage for selected Branch/WarehouseLocation,
// manual POS prices, atomic order + pending payment + Inventory issue,
// cash/change exactness, QR configuration and rollback on payment/stock failure.
// @spec ADR-065; BR-001; BR-002; SEC-001; ZAI:PROPOSAL-COMMERCE-BILLING-POS-20260910
// @tested tests/integration/fr183-pos.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createBusiness, createBranch, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { ROLE_INVENTORY_MANAGER, ROLE_SALES_REP } from '@/modules/identity/rbac'
import { createCategory, createProduct, createProductMaster } from '@/modules/inventory/application/inventory-catalog-service'
import { createLocation } from '@/modules/inventory/application/warehouse-location-service'
import { appendMovement, recordMovement } from '@/modules/inventory/application/inventory-stock-service'
import { applyPaymentAction } from '@/modules/commerce/application/payment-service'
import { checkoutPosSale, getPosTerminalCatalogue } from '@/modules/commerce/application/pos-cashier-service'
import { updateBillingProfile } from '@/modules/commerce/application/billing-invoice-service'

const NOW = new Date('2026-09-06T03:00:00Z')
const DOMAINS = ['projects', 'platform', 'commerce', 'inventory']
let tenant, business, otherBusiness, owner, cashier, member, branch, warehouse, product

describe('FR-183 atomic POS checkout', () => {
  beforeAll(async () => {
    const portfolio = await createPortfolio({ code: 'PF-FR183', name: 'POS Group' })
    tenant = await createTenant({ portfolioId: portfolio.id, code: 'TNT-FR183', name: 'POS Tenant' })
    business = await createBusiness({ tenantId: tenant.id, code: 'BUS-FR183', name: 'POS Fixture' })
    otherBusiness = await createBusiness({ tenantId: tenant.id, code: 'BUS-FR183-OTHER', name: 'Other POS Fixture' })
    branch = await createBranch({ tenantId: tenant.id, businessId: business.id, code: 'BR-FR183', name: 'POS Branch' })
    owner = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id], visibleDomains: DOMAINS, principal: { id: 'per-fr183-owner', code: 'PER-FR183-OWNER', displayName: 'POS Owner' } })
    cashier = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [], visibleDomains: DOMAINS, rolesByBusinessId: { [business.id]: [ROLE_SALES_REP, ROLE_INVENTORY_MANAGER] }, principal: { id: 'per-fr183-cashier', code: 'PER-FR183-CASHIER', displayName: 'Cashier' } })
    member = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [], visibleDomains: DOMAINS })
    const category = await createCategory({ businessId: business.id, code: 'pos-goods', nameTh: 'POS Goods', nameEn: 'POS Goods' }, { viewer: owner })
    const master = await createProductMaster({ businessId: business.id, code: 'PM-FR183', categoryId: category.id, nameTh: 'POS Item', nameEn: 'POS Item' }, { viewer: owner })
    product = await createProduct({ businessId: business.id, code: 'SKU-FR183', productMasterId: master.id, name: 'POS Item' }, { viewer: owner })
    warehouse = await createLocation({ businessId: business.id, code: 'LOC-FR183', name: 'POS Stock', type: 'TH_FINISHED_GOODS' }, { viewer: owner })
    await recordMovement({ businessId: business.id, productId: product.id, kind: 'RECEIPT', quantity: 10, targetLocationId: warehouse.id, reference: 'FIXTURE:FR183' }, { viewer: owner, now: NOW })
  })

  const checkout = (over = {}, viewer = cashier) => checkoutPosSale(business.id, {
    businessId: business.id,
    branchId: branch.id,
    warehouseLocationId: warehouse.id,
    lines: [{ productId: product.id, qty: 2, unitPrice: 10, ...(over.line ?? {}) }],
    payment: { method: 'CASH', receivedAmount: 25, ...(over.payment ?? {}) },
    ...(over.meta ?? {}),
  }, { viewer, now: NOW })

  it('catalogue returns identity and on-hand while leaving price manual', async () => {
    const catalogue = await getPosTerminalCatalogue(business.id, { viewer: member })
    expect(catalogue.branches).toEqual(expect.arrayContaining([expect.objectContaining({ id: branch.id })]))
    expect(catalogue.warehouseLocations).toEqual(expect.arrayContaining([expect.objectContaining({ id: warehouse.id })]))
    expect(catalogue.items.find((item) => item.productId === product.id)).toMatchObject({ code: 'SKU-FR183', onHand: 10, unitPrice: null })
    expect(catalogue.items.find((item) => item.productId === product.id)).not.toHaveProperty('price')
  })

  it('creates a completed WALK_IN order and VERIFIED cash payment atomically, with exact cash change and located stock issue', async () => {
    const result = await checkout()
    expect(result).toMatchObject({ success: true, status: 'VERIFIED', paymentStatus: 'VERIFIED', totalSatang: 2000, totalAmount: 20, receivedAmount: 25, changeAmount: 5, paymentMethod: 'CASH', branch: { id: branch.id }, warehouseLocation: { id: warehouse.id }, order: { status: 'COMPLETED', origin: 'WALK_IN', paymentState: 'PAID', paid: 20 } })
    const movement = await prisma.stockMovement.findFirst({ where: { salesOrderId: result.orderId, productId: product.id, kind: 'ISSUE' } })
    expect(movement).toMatchObject({ quantity: -2, sourceLocationId: warehouse.id, reference: `POS:${result.orderCode}` })
    const payment = await prisma.payment.findUnique({ where: { id: result.paymentId } })
    expect(payment).toMatchObject({ amountSatang: 2000, status: 'VERIFIED', verifiedAt: NOW, verifiedByPersonId: 'per-fr183-cashier' })
    const audit = await prisma.auditEvent.findFirst({ where: { entityId: result.paymentId, action: 'PAYMENT_VERIFIED' } })
    expect(audit).toMatchObject({ actorId: 'per-fr183-cashier' })
    expect(JSON.stringify(audit)).toContain('selfVerified')
  })

  it('leaves transfer and card money PENDING until a second person verifies it', async () => {
    for (const method of ['TRANSFER', 'CARD', 'OTHER']) {
      const result = await checkout({ line: { qty: 1 }, payment: { method, receivedAmount: 10 } })
      expect(result).toMatchObject({ status: 'PENDING', paymentStatus: 'PENDING', order: { paymentState: 'UNPAID' } })
      expect(await prisma.payment.findUnique({ where: { id: result.paymentId } })).toMatchObject({ status: 'PENDING', verifiedAt: null, verifiedByPersonId: null })
      const verified = await applyPaymentAction(result.paymentId, { action: 'VERIFY', version: 1 }, { viewer: owner, now: NOW })
      expect(verified.order).toMatchObject({ paid: 10, paymentState: 'PAID' })
    }
  })

  it('rejects a persisted integer overflow before writes and keeps maximum cash change exact', async () => {
    const beforeOrders = await prisma.salesOrder.count({ where: { businessId: business.id } })
    const beforePayments = await prisma.payment.count({ where: { businessId: business.id } })
    const beforeMovements = await prisma.stockMovement.count({ where: { businessId: business.id } })
    await expect(checkout({ line: { qty: 2, unitPrice: 15000000 }, payment: { receivedAmount: 30000000 } })).rejects.toMatchObject({ status: 422, message: 'POS_AMOUNT_INVALID' })
    expect(await prisma.salesOrder.count({ where: { businessId: business.id } })).toBe(beforeOrders)
    expect(await prisma.payment.count({ where: { businessId: business.id } })).toBe(beforePayments)
    expect(await prisma.stockMovement.count({ where: { businessId: business.id } })).toBe(beforeMovements)
    const maximumCash = await checkout({ line: { qty: 1, unitPrice: 0.01 }, payment: { receivedAmount: 21474836.47 } })
    expect(maximumCash).toMatchObject({ totalSatang: 1, receivedAmountSatang: 2147483647, changeAmountSatang: 2147483646 })
  })

  it('requires both Commerce order authority and Inventory write authority, and refuses cross-scope locations', async () => {
    await expect(checkout({}, member)).rejects.toMatchObject({ status: 404 })
    await expect(checkout({ meta: { branchId: 'wrong-branch' } }, cashier)).rejects.toMatchObject({ status: 422, message: 'POS_BRANCH_NOT_CONFIGURED' })
    await expect(checkout({ meta: { warehouseLocationId: 'wrong-location' } }, cashier)).rejects.toMatchObject({ status: 422, message: 'WAREHOUSE_LOCATION_NOT_FOUND' })
    const invisible = makeViewer({ visibleBusinessIds: [otherBusiness.id], ownedBusinessIds: [otherBusiness.id], visibleDomains: DOMAINS })
    await expect(checkout({}, invisible)).rejects.toMatchObject({ status: 404 })
  })

  it('keeps the existing payment verifier boundary and rolls back shortage or duplicate-reference failures', async () => {
    const beforeOrders = await prisma.salesOrder.count({ where: { businessId: business.id } })
    const beforePayments = await prisma.payment.count({ where: { businessId: business.id } })
    const beforeMovements = await prisma.stockMovement.count({ where: { businessId: business.id } })
    await expect(checkout({ line: { qty: Number.MAX_SAFE_INTEGER }, payment: { receivedAmount: 1000000000000 } })).rejects.toMatchObject({ status: 422, message: 'POS_AMOUNT_INVALID' })
    await expect(checkout({ payment: { receivedAmount: 20.001 } })).rejects.toThrow()
    expect(await prisma.salesOrder.count({ where: { businessId: business.id } })).toBe(beforeOrders)
    expect(await prisma.payment.count({ where: { businessId: business.id } })).toBe(beforePayments)
    expect(await prisma.stockMovement.count({ where: { businessId: business.id } })).toBe(beforeMovements)
    await expect(checkout({ line: { qty: 100 }, payment: { bankReference: 'POS-DUP-1', receivedAmount: 1000 } })).rejects.toMatchObject({ status: 409 })
    expect(await prisma.salesOrder.count({ where: { businessId: business.id } })).toBe(beforeOrders)
    expect(await prisma.payment.count({ where: { businessId: business.id } })).toBe(beforePayments)
    expect(await prisma.stockMovement.count({ where: { businessId: business.id } })).toBe(beforeMovements)
    const first = await checkout({ payment: { bankReference: 'POS-DUP-1' } })
    await expect(applyPaymentAction(first.paymentId, { action: 'VERIFY', version: 1 }, { viewer: cashier, now: NOW })).rejects.toMatchObject({ status: 404 })
    await expect(checkout({ payment: { bankReference: 'POS-DUP-1' } })).rejects.toMatchObject({ status: 409, message: 'PAYMENT_REFERENCE_TAKEN' })
    const sameRefRows = await prisma.payment.findMany({ where: { bankReference: 'POS-DUP-1' } })
    expect(sameRefRows).toHaveLength(1)
  })

  it('requires configured PromptPay for QR while preserving PENDING status', async () => {
    await updateBillingProfile(business.id, { promptPayProvider: 'PROMPTPAY', promptPayTargetType: 'MOBILE', promptPayTarget: '0812345678', promptPayActive: true, promptPayVerifiedAt: '2026-01-02T00:00:00Z' }, { viewer: owner })
    const result = await checkout({ payment: { method: 'QR', receivedAmount: 20 } })
    expect(result).toMatchObject({ paymentStatus: 'PENDING', paymentMethod: 'QR', promptPay: { provider: 'PROMPTPAY', amountSatang: 2000 } })
    await expect(checkout({ payment: { method: 'QR', receivedAmount: 20 }, line: { qty: 1 } }, member)).rejects.toMatchObject({ status: 404 })
  })
})

// The owner's rule (2026-12-26): a POS sale takes from the sales location first,
// then from unlocated stock, and is refused only when both together are short.
describe('FR-183 POS takes from the sales location, then from unlocated stock', () => {
  let seq = 0
  let shop, store
  beforeAll(async () => {
    shop = await createLocation({ businessId: business.id, code: 'LOC-FR183-SHOP', name: 'Shop floor', type: 'TH_FINISHED_GOODS' }, { viewer: owner })
    store = await createLocation({ businessId: business.id, code: 'LOC-FR183-STORE', name: 'Back store', type: 'TH_FINISHED_GOODS' }, { viewer: owner })
  })

  const newProduct = async (trackingMode) => {
    seq += 1
    const category = await createCategory({ businessId: business.id, code: `pos-fb-${seq}`, nameTh: 'Fallback', nameEn: 'Fallback' }, { viewer: owner })
    const master = await createProductMaster({ businessId: business.id, code: `PM-FB-${seq}`, categoryId: category.id, nameTh: 'Fallback', nameEn: 'Fallback' }, { viewer: owner })
    return createProduct({ businessId: business.id, code: `SKU-FB-${seq}`, productMasterId: master.id, name: 'Fallback', ...(trackingMode ? { trackingMode } : {}) }, { viewer: owner })
  }
  const receive = (p, quantity, locationId, extra = {}) => recordMovement({ businessId: business.id, productId: p.id, kind: 'RECEIPT', quantity, ...(locationId ? { targetLocationId: locationId } : {}), ...extra }, { viewer: owner, now: NOW })
  const sell = (p, qty) => checkoutPosSale(business.id, {
    businessId: business.id, branchId: branch.id, warehouseLocationId: shop.id,
    lines: [{ productId: p.id, qty, unitPrice: 10 }],
    payment: { method: 'CASH', receivedAmount: 1000 },
  }, { viewer: cashier, now: NOW })
  const issues = (orderId) => prisma.stockMovement.findMany({ where: { salesOrderId: orderId, kind: 'ISSUE' }, include: { lot: true } })
  const issued = async (orderId) => (await issues(orderId)).map((r) => [r.sourceLocationId, r.quantity]).sort((a, b) => a[1] - b[1])

  it('splits the issue when the sales location holds only part of it', async () => {
    const p = await newProduct()
    await receive(p, 3, shop.id)
    await receive(p, 4)
    const result = await sell(p, 5)
    expect(await issued(result.orderId)).toEqual([[shop.id, -3], [null, -2]])
    expect(result.stockDeductions[0]).toMatchObject({ quantity: 5, onHandAfter: 2 })
    expect(result.stockDeductions[0].movementIds).toHaveLength(2)
  })

  it('sells stock that was received without a location', async () => {
    const p = await newProduct()
    await receive(p, 4)
    const result = await sell(p, 4)
    expect(await issued(result.orderId)).toEqual([[null, -4]])
  })

  it('refuses, writing nothing, when the rest is held at another location', async () => {
    const p = await newProduct()
    await receive(p, 2, shop.id)
    await receive(p, 1)
    await receive(p, 5, store.id)
    const before = await prisma.stockMovement.count({ where: { productId: p.id } })
    await expect(sell(p, 4)).rejects.toMatchObject({ status: 409, message: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK', details: { locationId: shop.id, onHand: 2, unlocated: 1, requested: 4 } })
    expect(await prisma.stockMovement.count({ where: { productId: p.id } })).toBe(before)
  })

  it('counts a location already below zero against the unlocated stock', async () => {
    const p = await newProduct()
    await receive(p, 10)
    await receive(p, 5, store.id)
    // What a POS sale wrote before this rule: a located issue with nothing there.
    await prisma.$transaction((tx) => appendMovement(tx, { businessId: business.id, productId: p.id, kind: 'ISSUE', quantity: 4, sourceLocationId: shop.id }, { viewer: owner }))
    await expect(sell(p, 7)).rejects.toMatchObject({ message: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK' })
    const result = await sell(p, 6)
    expect(await issued(result.orderId)).toEqual([[null, -6]])
  })

  // A negative unlocated balance does not reduce what the location holds (owner, 2026-12-26).
  const issueUnlocated = (p, quantity) => prisma.$transaction((tx) => appendMovement(tx, { businessId: business.id, productId: p.id, kind: 'ISSUE', quantity }, { viewer: owner }))

  it('sells what the location holds while the unlocated balance is negative', async () => {
    const p = await newProduct()
    await receive(p, 5, shop.id)
    await receive(p, 10, store.id)
    await issueUnlocated(p, 5) // a sales order fulfilled with no location
    const result = await sell(p, 3)
    expect(await issued(result.orderId)).toEqual([[shop.id, -3]])
  })

  it('refuses more than the location holds while the unlocated balance is negative', async () => {
    const p = await newProduct()
    await receive(p, 5, shop.id)
    await receive(p, 10, store.id)
    await issueUnlocated(p, 5)
    const before = await prisma.stockMovement.count({ where: { productId: p.id } })
    await expect(sell(p, 6)).rejects.toMatchObject({ status: 409, message: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK', details: { locationId: shop.id, onHand: 5, unlocated: -5, requested: 6 } })
    expect(await prisma.stockMovement.count({ where: { productId: p.id } })).toBe(before)
  })

  it('still refuses a sale that would take the Business-wide on-hand below zero (FR-155)', async () => {
    const p = await newProduct()
    await receive(p, 5, shop.id)
    await issueUnlocated(p, 5)
    await expect(sell(p, 1)).rejects.toMatchObject({ status: 409, message: 'INVENTORY_INSUFFICIENT_STOCK' })
  })

  it('sells the location lot while the same lot is negative in the unlocated stock', async () => {
    const p = await newProduct('LOT')
    await receive(p, 5, shop.id, { lotCode: 'NEG-A', expiresAt: '2027-06-01' })
    await receive(p, 10, store.id, { lotCode: 'NEG-A' })
    await issueUnlocated(p, 5)
    const result = await sell(p, 3)
    expect((await issues(result.orderId)).map((r) => [r.lot.code, r.sourceLocationId, r.quantity])).toEqual([['NEG-A', shop.id, -3]])
  })

  it('keeps a lot bounded by its Business-wide on-hand', async () => {
    const p = await newProduct('LOT')
    await receive(p, 5, shop.id, { lotCode: 'DRAWN-A', expiresAt: '2027-06-01' })
    await receive(p, 10, store.id, { lotCode: 'DRAWN-B', expiresAt: '2028-06-01' })
    await issueUnlocated(p, 5) // FEFO draws DRAWN-A to zero Business-wide
    await expect(sell(p, 1)).rejects.toMatchObject({ status: 409, message: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK' })
  })

  it('takes the location lot before an earlier-expiring unlocated lot', async () => {
    const p = await newProduct('LOT')
    await receive(p, 2, shop.id, { lotCode: 'FB-LATE', expiresAt: '2028-06-01' })
    await receive(p, 3, null, { lotCode: 'FB-EARLY', expiresAt: '2027-06-01' })
    const result = await sell(p, 4)
    const rows = (await issues(result.orderId)).map((r) => [r.lot.code, r.sourceLocationId, r.quantity]).sort()
    expect(rows).toEqual([['FB-EARLY', null, -2], ['FB-LATE', shop.id, -2]])
  })

  it('takes a named serial from whichever of the two buckets holds it', async () => {
    const p = await newProduct('SERIAL')
    await receive(p, 1, shop.id, { serialNos: ['FB-S1'] })
    await receive(p, 1, null, { serialNos: ['FB-S2'] })
    await receive(p, 1, store.id, { serialNos: ['FB-S3'] })
    const take = (serialNos) => prisma.$transaction((tx) => appendMovement(tx, { businessId: business.id, productId: p.id, kind: 'ISSUE', quantity: serialNos.length, serialNos, sourceLocationId: shop.id }, { viewer: owner, unlocatedFallback: true }))
    await expect(take(['FB-S3'])).rejects.toMatchObject({ message: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK' })
    const result = await take(['FB-S1', 'FB-S2'])
    expect(result.movements.map((r) => r.sourceLocationId)).toEqual([shop.id, null])
  })
})
