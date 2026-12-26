// @req FR-174 — warehouse locations and the located ledger against a real
//   database: identity and authority, the atomic transfer that leaves
//   Business-wide on-hand untouched, the located view that reports its
//   unlocated remainder, the branded-stock refusal, and the lot identity a
//   transfer preserves.
// @spec ADR-074 D1, D2; BR-026; BR-028; BR-002; SEC-001; FR-072
// @tested tests/integration/fr174-warehouse-locations.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createPortfolio, createTenant, createBusiness } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { ROLE_INVENTORY_MANAGER } from '@/modules/identity/rbac'
import { createCategory, createProduct, createProductMaster } from '@/modules/inventory/application/inventory-catalog-service'
import { recordMovement } from '@/modules/inventory/application/inventory-stock-service'
import { applyLocationAction, createLocation, listLocations, locationStock } from '@/modules/inventory/application/warehouse-location-service'
import { transferStock } from '@/modules/inventory/application/location-transfer-service'

const DOMAINS = ['projects', 'platform', 'inventory']
let tenant, business, owner, manager, member, master, tumbler, branded, teaLot
let raw, wip, finished, scrap, foreign
const b = () => business.id

describe('FR-174 Warehouse locations and the located ledger', () => {
  beforeAll(async () => {
    const portfolio = await createPortfolio({ code: 'PF-WHLOC', name: 'Warehouse Group' })
    tenant = await createTenant({ portfolioId: portfolio.id, code: 'TNT-WHLOC', name: 'Warehouse Tenant' })
    business = await createBusiness({ tenantId: tenant.id, code: 'BUS-WHLOC', name: 'SmartGift-like' })
    const otherBusiness = await createBusiness({ tenantId: tenant.id, code: 'BUS-WHLOC-2', name: 'Other' })
    owner = makeViewer({ visibleBusinessIds: [b()], ownedBusinessIds: [b()], visibleDomains: DOMAINS })
    manager = makeViewer({ visibleBusinessIds: [b()], ownedBusinessIds: [], visibleDomains: DOMAINS, rolesByBusinessId: { [b()]: [ROLE_INVENTORY_MANAGER] } })
    member = makeViewer({ visibleBusinessIds: [b()], ownedBusinessIds: [], visibleDomains: DOMAINS })
    const foreignOwner = makeViewer({ visibleBusinessIds: [otherBusiness.id], ownedBusinessIds: [otherBusiness.id], visibleDomains: DOMAINS })

    const category = await createCategory({ businessId: b(), code: 'drinkware', nameTh: 'แก้วน้ำ', nameEn: 'Drinkware' }, { viewer: owner })
    master = await createProductMaster({ businessId: b(), code: 'PM-TUMBLER', categoryId: category.id, nameTh: 'กระบอกน้ำ', nameEn: 'Tumbler' }, { viewer: owner })
    tumbler = await createProduct({ businessId: b(), code: 'COMP-TUMBLER-SUS304-500ML', productMasterId: master.id, name: 'SUS304 500ml' }, { viewer: owner })
    branded = await createProduct({ businessId: b(), code: 'BRANDED-TUMBLER-PTT', productMasterId: master.id, name: 'PTT tumbler', itemKind: 'CUSTOM_COMPONENT', dedicatedCustomerId: 'cust-ptt', dedicatedSalesOrderId: 'so-ptt-1' }, { viewer: owner })
    teaLot = await createProduct({ businessId: b(), code: 'COMP-PB-10000MAH', productMasterId: master.id, name: 'Power bank', trackingMode: 'LOT' }, { viewer: owner })

    raw = await createLocation({ businessId: b(), code: 'LOC-TH-RAW-01', name: 'คลังวัตถุดิบกลาง', type: 'TH_CENTRAL_RAW' }, { viewer: owner })
    wip = await createLocation({ businessId: b(), code: 'LOC-TH-LASER', name: 'ห้องยิงเลเซอร์', type: 'TH_WIP_CUSTOMIZATION' }, { viewer: manager })
    finished = await createLocation({ businessId: b(), code: 'LOC-TH-FG', name: 'คลังสินค้าสำเร็จรูป', type: 'TH_FINISHED_GOODS' }, { viewer: owner })
    scrap = await createLocation({ businessId: b(), code: 'LOC-TH-SCRAP', name: 'ของเสีย', type: 'TH_QUARANTINE_SCRAP' }, { viewer: owner })
    foreign = await createLocation({ businessId: otherBusiness.id, code: 'LOC-OTHER', name: 'Other', type: 'TH_CENTRAL_RAW' }, { viewer: foreignOwner })
  })

  it('AC-174.1 — a location is Business-scoped with a Tenant-unique code, typed, and writable only by an inventory authority', async () => {
    expect(raw).toMatchObject({ code: 'LOC-TH-RAW-01', type: 'TH_CENTRAL_RAW', isVirtual: false, status: 'ACTIVE', version: 1 })

    const vessel = await createLocation({ businessId: b(), code: 'LOC-SEA-01', name: 'ตู้คอนเทนเนอร์บนเรือ', type: 'INTL_SEA_TRANSIT', isVirtual: true }, { viewer: owner })
    expect(vessel.isVirtual).toBe(true)

    await expect(createLocation({ businessId: b(), code: 'LOC-TH-RAW-01', name: 'dup', type: 'TH_CENTRAL_RAW' }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'WAREHOUSE_LOCATION_CODE_TAKEN' })
    await expect(createLocation({ businessId: b(), code: 'LOC-X', name: 'x', type: 'MOON_BASE' }, { viewer: owner })).rejects.toThrow()
    // FR-072 — a member who may see the domain may not write it, and the
    // refusal is the same 404 an unknown Business gets.
    await expect(createLocation({ businessId: b(), code: 'LOC-Y', name: 'y', type: 'TH_CENTRAL_RAW' }, { viewer: member }))
      .rejects.toMatchObject({ status: 404, message: 'Business not found' })

    const list = await listLocations({ businessId: b(), viewer: member })
    expect(list.map((l) => l.code)).toContain('LOC-SEA-01')
    expect(list.every((l) => l.businessId === b())).toBe(true)
    const audits = await prisma.auditEvent.findMany({ where: { entityType: 'WAREHOUSE_LOCATION', entityId: raw.id } })
    expect(audits.map((a) => a.action)).toEqual(['WAREHOUSE_LOCATION_CREATED'])
  })

  it('AC-174.2 — a transfer moves stock between locations in one transaction and leaves Business-wide on-hand untouched', async () => {
    await recordMovement({ businessId: b(), productId: tumbler.id, kind: 'RECEIPT', quantity: 1000, reference: 'GRN:INITIAL', targetLocationId: raw.id, costSatang: 11346 }, { viewer: owner })

    const before = await prisma.stockMovement.aggregate({ where: { productId: tumbler.id }, _sum: { quantity: true } })
    const result = await transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: wip.id, quantity: 510, reference: 'CWO:TEST' }, { viewer: manager })
    const after = await prisma.stockMovement.aggregate({ where: { productId: tumbler.id }, _sum: { quantity: true } })

    expect(after._sum.quantity).toBe(before._sum.quantity)
    expect(result).toMatchObject({ quantity: 510, sourceLocationId: raw.id, targetLocationId: wip.id })
    // Two rows, one each way, both carrying their end of the move.
    expect(result.issued.movements[0]).toMatchObject({ kind: 'ISSUE', quantity: -510, sourceLocationId: raw.id })
    expect(result.received[0].movements[0]).toMatchObject({ kind: 'RECEIPT', quantity: 510, targetLocationId: wip.id })

    const located = await locationStock({ businessId: b(), productId: tumbler.id, viewer: member })
    expect(located.total).toBe(1000)
    expect(located.unlocated).toBe(0)
    expect(located.located.map((r) => [r.code, r.onHand]).sort()).toEqual([['LOC-TH-LASER', 510], ['LOC-TH-RAW-01', 490]])
  })

  it('AC-174.3 — a transfer is refused when it names one place twice, an unknown place, another Business\'s place, or more than the source holds', async () => {
    await expect(transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: raw.id, quantity: 1 }, { viewer: owner })).rejects.toThrow()
    await expect(transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: 'nope', quantity: 1 }, { viewer: owner }))
      .rejects.toMatchObject({ status: 422, message: 'WAREHOUSE_LOCATION_NOT_FOUND' })
    await expect(transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: foreign.id, quantity: 1 }, { viewer: owner }))
      .rejects.toMatchObject({ status: 422, message: 'WAREHOUSE_LOCATION_NOT_FOUND' })
    await expect(transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: wip.id, quantity: 99999 }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'INVENTORY_INSUFFICIENT_STOCK' })
    await expect(transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: wip.id, quantity: 1 }, { viewer: member }))
      .rejects.toMatchObject({ status: 404 })
  })

  it('AC-174.4 — branded stock can never be transferred back into a generic-stock location (BR-028)', async () => {
    await recordMovement({ businessId: b(), productId: branded.id, kind: 'RECEIPT', quantity: 100, targetLocationId: wip.id, customerId: 'cust-ptt', salesOrderId: 'so-ptt-1' }, { viewer: owner })
    await expect(transferStock({ businessId: b(), productId: branded.id, sourceLocationId: wip.id, targetLocationId: raw.id, quantity: 10 }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'INVENTORY_CUSTOM_COMPONENT_NOT_RETURNABLE' })
    // Quarantine is not the free pool, so a write-off route stays open.
    const toScrap = await transferStock({ businessId: b(), productId: branded.id, sourceLocationId: wip.id, targetLocationId: scrap.id, quantity: 10 }, { viewer: owner })
    expect(toScrap.quantity).toBe(10)
    const located = await locationStock({ businessId: b(), productId: branded.id, viewer: member })
    expect(located.located.map((r) => [r.code, r.onHand]).sort()).toEqual([['LOC-TH-LASER', 90], ['LOC-TH-SCRAP', 10]])
  })

  it('AC-174.5 — a lot-tracked transfer keeps its batch identity, and its receivedQty is not inflated by the move', async () => {
    await recordMovement({ businessId: b(), productId: teaLot.id, kind: 'RECEIPT', quantity: 200, lotCode: 'LOT-PB-2026A', targetLocationId: raw.id }, { viewer: owner })
    const lot = await prisma.productLot.findFirst({ where: { productId: teaLot.id, code: 'LOT-PB-2026A' } })
    expect(lot.receivedQty).toBe(200)

    const moved = await transferStock({ businessId: b(), productId: teaLot.id, sourceLocationId: raw.id, targetLocationId: finished.id, quantity: 50 }, { viewer: owner })
    expect(moved.allocations).toEqual([{ lotId: lot.id, qty: 50 }])
    expect(moved.received[0].movements[0].lotId).toBe(lot.id)

    const after = await prisma.productLot.findUnique({ where: { id: lot.id } })
    // A transfer is not an arrival from outside, so the batch's intake is unchanged.
    expect(after.receivedQty).toBe(200)
    const located = await locationStock({ businessId: b(), productId: teaLot.id, viewer: member })
    expect(located.located.map((r) => [r.code, r.onHand]).sort()).toEqual([['LOC-TH-FG', 50], ['LOC-TH-RAW-01', 150]])
  })

  it('AC-174.6 — an unlocated row is reported beside the total, never folded into a location (BR-026)', async () => {
    // A movement written the way every movement before ADR-074 was written.
    await recordMovement({ businessId: b(), productId: tumbler.id, kind: 'RECEIPT', quantity: 40, reference: 'LEGACY' }, { viewer: owner })
    const located = await locationStock({ businessId: b(), productId: tumbler.id, viewer: member })
    expect(located.unlocated).toBe(40)
    expect(located.total).toBe(1040)
    expect(located.located.reduce((sum, r) => sum + r.onHand, 0)).toBe(1000)
  })

  it('AC-174.7 — a location holding stock cannot be archived; an empty one can, and archiving stops new transfers', async () => {
    await expect(applyLocationAction(raw.id, { action: 'ARCHIVE', version: raw.version }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'WAREHOUSE_LOCATION_NOT_EMPTY' })

    const spare = await createLocation({ businessId: b(), code: 'LOC-SPARE', name: 'ชั้นว่าง', type: 'TH_CENTRAL_RAW' }, { viewer: owner })
    const renamed = await applyLocationAction(spare.id, { action: 'UPDATE', version: spare.version, fields: { name: 'ชั้นว่าง (ปิด)' } }, { viewer: owner })
    expect(renamed).toMatchObject({ name: 'ชั้นว่าง (ปิด)', version: 2 })
    await expect(applyLocationAction(spare.id, { action: 'UPDATE', version: 1, fields: { name: 'stale' } }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'WAREHOUSE_LOCATION_VERSION_CONFLICT' })

    const archived = await applyLocationAction(spare.id, { action: 'ARCHIVE', version: renamed.version }, { viewer: owner })
    expect(archived.status).toBe('ARCHIVED')
    await expect(transferStock({ businessId: b(), productId: tumbler.id, sourceLocationId: raw.id, targetLocationId: spare.id, quantity: 1 }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'WAREHOUSE_LOCATION_NOT_FOUND' })
    // The row survives archiving, so past movements stay readable.
    expect(await prisma.warehouseLocation.findUnique({ where: { id: spare.id } })).not.toBeNull()
  })
})

describe('FR-174 A transfer takes only what its source location holds', () => {
  const DOMAIN_LIST = ['projects', 'platform', 'inventory']
  let biz, boss, masterId, from, to, other

  const id = () => biz.id
  const product = (code, extra = {}) => createProduct({ businessId: id(), code, productMasterId: masterId, name: code, ...extra }, { viewer: boss })
  const receive = (productId, quantity, location, extra = {}) =>
    recordMovement({ businessId: id(), productId, kind: 'RECEIPT', quantity, ...(location ? { targetLocationId: location.id } : {}), ...extra }, { viewer: boss })
  const move = (productId, quantity, source, target, extra = {}) =>
    transferStock({ businessId: id(), productId, sourceLocationId: source.id, targetLocationId: target.id, quantity, ...extra }, { viewer: boss })
  const held = async (productId) => Object.fromEntries((await locationStock({ businessId: id(), productId, viewer: boss })).located.map((r) => [r.code, r.onHand]))
  const rowCount = (productId) => prisma.stockMovement.count({ where: { productId } })
  const shortage = { status: 409, message: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK' }

  beforeAll(async () => {
    const portfolio = await createPortfolio({ code: 'PF-SRC', name: 'Source Group' })
    const t = await createTenant({ portfolioId: portfolio.id, code: 'TNT-SRC', name: 'Source Tenant' })
    biz = await createBusiness({ tenantId: t.id, code: 'BUS-SRC', name: 'Source Business' })
    boss = makeViewer({ visibleBusinessIds: [id()], ownedBusinessIds: [id()], visibleDomains: DOMAIN_LIST })
    const category = await createCategory({ businessId: id(), code: 'parts', nameTh: 'ชิ้นส่วน', nameEn: 'Parts' }, { viewer: boss })
    masterId = (await createProductMaster({ businessId: id(), code: 'PM-SRC', categoryId: category.id, nameTh: 'ชิ้นส่วน', nameEn: 'Part' }, { viewer: boss })).id
    from = await createLocation({ businessId: id(), code: 'SRC-A', name: 'ต้นทาง', type: 'TH_CENTRAL_RAW' }, { viewer: boss })
    to = await createLocation({ businessId: id(), code: 'SRC-B', name: 'ปลายทาง', type: 'TH_FINISHED_GOODS' }, { viewer: boss })
    other = await createLocation({ businessId: id(), code: 'SRC-C', name: 'อื่น', type: 'TH_CENTRAL_RAW' }, { viewer: boss })
  })

  it('AC-174.8 — stock held elsewhere or unlocated does not count toward the source', async () => {
    const p = await product('SRC-PLAIN')
    await receive(p.id, 10, from)
    await receive(p.id, 100, other)
    await receive(p.id, 100, null)
    const before = await rowCount(p.id)

    await expect(move(p.id, 11, from, to)).rejects.toMatchObject({ ...shortage, details: { locationId: from.id, onHand: 10, requested: 11 } })
    expect(await rowCount(p.id)).toBe(before)

    await move(p.id, 10, from, to)
    await expect(move(p.id, 1, from, to)).rejects.toMatchObject(shortage)
    expect(await held(p.id)).toEqual({ 'SRC-A': 0, 'SRC-B': 10, 'SRC-C': 100 })
  })

  it('AC-174.9 — FEFO picks only from the lots the source location holds', async () => {
    const p = await product('SRC-LOT', { trackingMode: 'LOT' })
    await receive(p.id, 50, other, { lotCode: 'EARLY', expiresAt: '2027-01-01' })
    await receive(p.id, 20, from, { lotCode: 'LATE', expiresAt: '2028-01-01' })
    const late = await prisma.productLot.findFirst({ where: { productId: p.id, code: 'LATE' } })

    await expect(move(p.id, 21, from, to)).rejects.toMatchObject(shortage)
    await expect(move(p.id, 1, from, to, { lotCode: 'EARLY' })).rejects.toMatchObject(shortage)

    const moved = await move(p.id, 15, from, to)
    expect(moved.allocations).toEqual([{ lotId: late.id, qty: 15 }])
  })

  it('AC-174.9 — a lot drawn down by an unlocated issue gives the source no more than the lot still has', async () => {
    const p = await product('SRC-LOT-DRAWN', { trackingMode: 'LOT' })
    await receive(p.id, 30, from, { lotCode: 'DRAWN' })
    await receive(p.id, 30, from, { lotCode: 'WHOLE' })
    const drawn = await prisma.productLot.findFirst({ where: { productId: p.id, code: 'DRAWN' } })
    const whole = await prisma.productLot.findFirst({ where: { productId: p.id, code: 'WHOLE' } })
    await recordMovement({ businessId: id(), productId: p.id, kind: 'ISSUE', quantity: 25, lotId: drawn.id }, { viewer: boss })

    const moved = await move(p.id, 30, from, to)
    expect(moved.allocations).toEqual([{ lotId: drawn.id, qty: 5 }, { lotId: whole.id, qty: 25 }])
  })

  it('AC-174.9 — a location short of loose units still moves what its lots cover', async () => {
    const p = await product('SRC-LOT-LOOSE', { trackingMode: 'LOT' })
    await receive(p.id, 20, from, { lotCode: 'L1' })
    await receive(p.id, 20, null, { lotCode: 'L1' })
    await recordMovement({ businessId: id(), productId: p.id, kind: 'ADJUSTMENT', quantity: 5 }, { viewer: boss })
    await recordMovement({ businessId: id(), productId: p.id, kind: 'ADJUSTMENT', quantity: -3, sourceLocationId: from.id }, { viewer: boss })
    const lot = await prisma.productLot.findFirst({ where: { productId: p.id, code: 'L1' } })

    expect((await move(p.id, 10, from, to)).allocations).toEqual([{ lotId: lot.id, qty: 10 }])
  })

  it('AC-174.10 — a serial unit moves only from the location that holds it', async () => {
    const p = await product('SRC-SERIAL', { trackingMode: 'SERIAL' })
    await receive(p.id, 1, from, { serialNos: ['SN-A'] })
    await receive(p.id, 1, other, { serialNos: ['SN-C'] })

    await expect(move(p.id, 1, from, to, { serialNos: ['SN-C'] })).rejects.toMatchObject(shortage)
    await move(p.id, 1, from, to, { serialNos: ['SN-A'] })
    expect(await held(p.id)).toEqual({ 'SRC-A': 0, 'SRC-B': 1, 'SRC-C': 1 })
  })

  it('AC-174.12 — a plain issue naming a source takes only what that location holds', async () => {
    const p = await product('SRC-ISSUE')
    await receive(p.id, 5, from)
    await receive(p.id, 100, null)
    const issue = (quantity, source) =>
      recordMovement({ businessId: id(), productId: p.id, kind: 'ISSUE', quantity, ...(source ? { sourceLocationId: source.id } : {}) }, { viewer: boss })
    const before = await rowCount(p.id)

    await expect(issue(6, from)).rejects.toMatchObject({ ...shortage, details: { locationId: from.id, onHand: 5, requested: 6 } })
    expect(await rowCount(p.id)).toBe(before)

    await issue(5, from)
    await expect(issue(1, from)).rejects.toMatchObject(shortage)
    // Legacy unlocated stock stays usable by a caller that names no location.
    expect((await issue(100)).onHandAfter).toBe(0)
  })

  it('AC-174.11 — two transfers racing for the same stock cannot both take it', async () => {
    const p = await product('SRC-RACE')
    await receive(p.id, 10, from)
    await receive(p.id, 10, other)

    const results = await Promise.allSettled([move(p.id, 8, from, to), move(p.id, 8, from, to)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((r) => r.status === 'rejected').reason).toMatchObject(shortage)
    expect((await held(p.id))['SRC-A']).toBe(2)
  })
})
