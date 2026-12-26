// An issue that names a source takes only what that location holds (FR-174),
// through the real SCM commands: transfers, plain issues, de-kitting and work
// orders. Mirrors apps/server fr174/fr176/fr177/fr178 AC-174.8..12,
// AC-176.8..11, AC-177.8..10 and AC-178.5 with the same codes.
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHarness, rejects } from '../support/harness.js'
import { BIZ, idem } from '../support/fixtures.js'

const OWNER = { sub: 'per-owner', grants: { [BIZ]: { owner: true, domains: ['inventory'], permissions: [] } } }
const SHORT = { status: 409, code: 'INVENTORY_LOCATION_INSUFFICIENT_STOCK' }
const LOC = Object.fromEntries([
  ['from', 'TH_CENTRAL_RAW'], ['to', 'TH_FINISHED_GOODS'], ['other', 'TH_CENTRAL_RAW'], ['bench', 'TH_WIP_CUSTOMIZATION'],
  ['emptied', 'TH_WIP_CUSTOMIZATION'], ['shelf', 'TH_CENTRAL_RAW'], ['line', 'TH_WIP_ASSEMBLY'], ['lineEmptied', 'TH_WIP_ASSEMBLY'],
].map(([key, type]) => [key, { id: `src-${key}`, code: `SRC-${key.toUpperCase()}`, type }]))

let h, master
before(async () => {
  h = createHarness({ products: [], seed: { locations: Object.values(LOC) } })
  const category = (await run('inventory.category.create', { code: 'parts', nameTh: 'ชิ้นส่วน', nameEn: 'Parts' })).category
  master = (await run('inventory.product-master.create', { code: 'PM-SRC', categoryId: category.id, nameTh: 'ชิ้นส่วน', nameEn: 'Part' })).master
})
after(() => h.close())

function run(action, body, targetId = null) { return h.run(h.as(OWNER), action, { body: { businessId: BIZ, ...body }, targetId, idempotencyKey: idem(action) }) }
const sku = (code, over = {}) => run('inventory.product.create', { code, productMasterId: master.id, name: code, ...over }).then((r) => r.product)
const move = (productId, kind, quantity, over = {}) => run('inventory.movement.record', { productId, kind, quantity, ...over }).then((r) => r.movement)
const receive = (productId, quantity, location, over = {}) => move(productId, 'RECEIPT', quantity, { ...(location ? { targetLocationId: location.id } : {}), ...over })
const issue = (productId, quantity, location, over = {}) => move(productId, 'ISSUE', quantity, { ...(location ? { sourceLocationId: location.id } : {}), ...over })
const transfer = (productId, quantity, source, target, over = {}) => run('inventory.transfer', { productId, sourceLocationId: source.id, targetLocationId: target.id, quantity, ...over }).then((r) => r.transfer)
const held = (productId) => h.bus.queries.locationStock(h.as(OWNER), { businessId: BIZ, productId }).then((r) => Object.fromEntries(r.located.map((l) => [l.locationId, l.onHand])))
const lotId = (productId, code) => h.store.read((sql) => sql.get('SELECT id FROM ProductLot WHERE productId = ? AND code = ?', productId, code).id)
const onHand = (productId) => h.store.read((sql) => Number(sql.get('SELECT COALESCE(SUM(quantity), 0) AS q FROM StockMovement WHERE productId = ?', productId).q))
const movementRows = () => h.count('StockMovement')

describe('[legacy] FR-174 a transfer or issue takes only what its source location holds', () => {
  test('AC-174.8 — stock held elsewhere or unlocated does not count toward the source', async () => {
    const p = await sku('SRC-PLAIN')
    await receive(p.id, 10, LOC.from)
    await receive(p.id, 100, LOC.other)
    await receive(p.id, 100, null)
    const rows = await movementRows()
    const error = await rejects(transfer(p.id, 11, LOC.from, LOC.to), SHORT)
    assert.deepEqual(error.details, { locationId: LOC.from.id, onHand: 10, requested: 11 })
    assert.equal(await movementRows(), rows)
    await transfer(p.id, 10, LOC.from, LOC.to)
    await rejects(transfer(p.id, 1, LOC.from, LOC.to), SHORT)
    assert.deepEqual(await held(p.id), { [LOC.from.id]: 0, [LOC.to.id]: 10, [LOC.other.id]: 100 })
  })

  test('AC-174.9 — FEFO picks only from the lots the source location holds', async () => {
    const p = await sku('SRC-LOT', { trackingMode: 'LOT' })
    await receive(p.id, 50, LOC.other, { lotCode: 'EARLY', expiresAt: '2027-01-01' })
    await receive(p.id, 20, LOC.from, { lotCode: 'LATE', expiresAt: '2028-01-01' })
    await rejects(transfer(p.id, 21, LOC.from, LOC.to), SHORT)
    await rejects(transfer(p.id, 1, LOC.from, LOC.to, { lotCode: 'EARLY' }), SHORT)
    assert.deepEqual((await transfer(p.id, 15, LOC.from, LOC.to)).allocations, [{ lotId: await lotId(p.id, 'LATE'), qty: 15 }])
  })

  test('AC-174.9 — a lot drawn down by an unlocated issue gives the source no more than the lot still has', async () => {
    const p = await sku('SRC-LOT-DRAWN', { trackingMode: 'LOT' })
    await receive(p.id, 30, LOC.from, { lotCode: 'DRAWN' })
    await receive(p.id, 30, LOC.from, { lotCode: 'WHOLE' })
    const drawn = await lotId(p.id, 'DRAWN')
    await issue(p.id, 25, null, { lotId: drawn })
    assert.deepEqual((await transfer(p.id, 30, LOC.from, LOC.to)).allocations, [{ lotId: drawn, qty: 5 }, { lotId: await lotId(p.id, 'WHOLE'), qty: 25 }])
  })

  test('AC-174.9 — a location short of loose units still moves what its lots cover', async () => {
    const p = await sku('SRC-LOT-LOOSE', { trackingMode: 'LOT' })
    await receive(p.id, 20, LOC.from, { lotCode: 'L1' })
    await receive(p.id, 20, null, { lotCode: 'L1' })
    await move(p.id, 'ADJUSTMENT', 5)
    await move(p.id, 'ADJUSTMENT', -3, { sourceLocationId: LOC.from.id })
    assert.deepEqual((await transfer(p.id, 10, LOC.from, LOC.to)).allocations, [{ lotId: await lotId(p.id, 'L1'), qty: 10 }])
  })

  test('AC-174.10 — a serial unit moves only from the location that holds it', async () => {
    const p = await sku('SRC-SERIAL', { trackingMode: 'SERIAL' })
    await receive(p.id, 1, LOC.from, { serialNos: ['SN-A'] })
    await receive(p.id, 1, LOC.other, { serialNos: ['SN-C'] })
    await rejects(transfer(p.id, 1, LOC.from, LOC.to, { serialNos: ['SN-C'] }), SHORT)
    await transfer(p.id, 1, LOC.from, LOC.to, { serialNos: ['SN-A'] })
    assert.deepEqual(await held(p.id), { [LOC.from.id]: 0, [LOC.to.id]: 1, [LOC.other.id]: 1 })
  })

  test('AC-174.11 — two transfers racing for the same stock cannot both take it', async () => {
    const p = await sku('SRC-RACE')
    await receive(p.id, 10, LOC.from)
    await receive(p.id, 10, LOC.other)
    const results = await Promise.allSettled([transfer(p.id, 8, LOC.from, LOC.to), transfer(p.id, 8, LOC.from, LOC.to)])
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, SHORT.code)
    assert.equal((await held(p.id))[LOC.from.id], 2)
  })

  test('AC-174.12 — a plain issue naming a source takes only what that location holds', async () => {
    const p = await sku('SRC-ISSUE')
    await receive(p.id, 5, LOC.from)
    await receive(p.id, 100, null)
    const rows = await movementRows()
    const error = await rejects(issue(p.id, 6, LOC.from), SHORT)
    assert.deepEqual(error.details, { locationId: LOC.from.id, onHand: 5, requested: 6 })
    assert.equal(await movementRows(), rows)
    await issue(p.id, 5, LOC.from)
    await rejects(issue(p.id, 1, LOC.from), SHORT)
    // Legacy unlocated stock stays usable by a caller that names no location.
    assert.equal((await issue(p.id, 100, null)).onHandAfter, 0)
  })
})

describe('[legacy] FR-176 a customization run and the work location', () => {
  let blank, n = 0
  before(async () => {
    blank = await sku('CWO-BLANK')
    await receive(blank.id, 1000, LOC.from, { costSatang: 1000 })
  })
  const cwo = {
    open: (over) => { n += 1; return run('inventory.customization-work-order.open', { rawProductId: blank.id, technique: 'SILK_SCREEN', netQuantity: 10, customerId: `cust-${n}`, salesOrderId: `so-${n}`, ...over }).then((r) => r.order) },
    act: (order, action, over = {}) => run('inventory.customization-work-order.action', { action, version: order.version, ...over }, order.id),
  }
  const release = async (over) => (await cwo.act(await cwo.open(over), 'RELEASE')).order

  test('AC-176.8 — a short run is closed to a second completion, and cancelling it returns nothing twice', async () => {
    const bench = { sourceLocationId: LOC.from.id, wipLocationId: LOC.bench.id, netQuantity: 100 }
    const short = async (order) => (await cwo.act(order, 'COMPLETE', { completedQty: 80, scrapQty: 5 })).order
    const toCancel = await short(await release(bench))
    const toRedo = await short(await release(bench))
    await release(bench) // another run's blanks now wait on the same bench
    const waiting = (await held(blank.id))[LOC.bench.id]
    const cancelled = await cwo.act(toCancel, 'CANCEL')
    assert.deepEqual([cancelled.order.status, cancelled.returned], ['CANCELLED', null])
    assert.equal((await held(blank.id))[LOC.bench.id], waiting)
    const rows = await movementRows()
    await rejects(cwo.act(toRedo, 'COMPLETE', { completedQty: 1 }), { status: 409, code: 'CUSTOMIZATION_WORK_ORDER_BLOCKED' })
    assert.equal(await movementRows(), rows)
  })

  test('AC-176.9 — completion consumes only what the work location still holds', async () => {
    const released = await release({ sourceLocationId: LOC.from.id, wipLocationId: LOC.emptied.id, netQuantity: 40 })
    await transfer(blank.id, 10, LOC.emptied, LOC.from)
    const rows = await movementRows()
    await rejects(cwo.act(released, 'COMPLETE', { completedQty: 40, scrapQty: 1 }), SHORT)
    assert.equal(await movementRows(), rows)
  })

  test('AC-176.11 — a run that names one location is released only if that location holds the stock', async () => {
    await receive(blank.id, 50, null)
    await rejects(release({ sourceLocationId: LOC.shelf.id }), SHORT)
    await rejects(release({ wipLocationId: LOC.shelf.id }), SHORT)
    await receive(blank.id, 11, LOC.shelf)
    const released = await release({ sourceLocationId: LOC.shelf.id })
    assert.equal((await cwo.act(released, 'COMPLETE', { completedQty: 10 })).order.status, 'COMPLETED')
  })

  test('AC-176.10 — a run that names no location still consumes unlocated stock', async () => {
    await receive(blank.id, 20, null)
    const released = await release({})
    assert.equal((await cwo.act(released, 'COMPLETE', { completedQty: 10 })).order.status, 'COMPLETED')
  })
})

describe('[legacy] FR-177 / FR-178 kitting, de-kitting and locations', () => {
  let tumbler, box, giftSet, recipe
  before(async () => {
    tumbler = await sku('KIT-TUMBLER')
    box = await sku('KIT-BOX', { itemKind: 'PACKAGING_MATERIAL' })
    giftSet = await sku('KIT-SET', { itemKind: 'FINISHED_SET' })
    await run('inventory.product.flowaccount-sku', { flowAccountSku: 'TMS06-4(P-16)' }, giftSet.id)
    for (const p of [tumbler, box]) await receive(p.id, 1000, LOC.from, { costSatang: 1000 })
    recipe = (await run('inventory.recipe.create', { code: 'RCP-SRC', productId: giftSet.id, name: 'Set × 10', batchSize: 10, scrapAllowanceFactor: 0.1, lines: [tumbler, box].map((p) => ({ componentProductId: p.id, qty: 10 })) })).recipe
  })
  const kwo = {
    open: (over) => run('inventory.kitting-work-order.open', { recipeId: recipe.id, plannedQty: 20, ...over }).then((r) => r.order),
    act: (order, action, over = {}) => run('inventory.kitting-work-order.action', { action, version: order.version, ...over }, order.id),
  }

  test('AC-177.8 — a short run is closed to a second completion', async () => {
    const order = await kwo.open({ sourceLocationId: LOC.from.id, wipLocationId: LOC.line.id, targetLocationId: LOC.to.id })
    const released = (await kwo.act(order, 'RELEASE')).order
    const short = await kwo.act(released, 'COMPLETE', { assembledQty: 10 })
    assert.equal(short.order.status, 'BLOCKED_SHORTAGE')
    const rows = await movementRows()
    await rejects(kwo.act(short.order, 'COMPLETE', { assembledQty: 5 }), { status: 409, code: 'KITTING_WORK_ORDER_BLOCKED' })
    assert.equal(await movementRows(), rows)
  })

  test('AC-177.9 — completion consumes only what the assembly line still holds, all or nothing', async () => {
    for (const p of [tumbler, box]) await receive(p.id, 100, LOC.lineEmptied)
    const released = (await kwo.act(await kwo.open({ wipLocationId: LOC.lineEmptied.id, targetLocationId: LOC.to.id }), 'RELEASE')).order
    await issue(box.id, 85, LOC.lineEmptied)
    const rows = await movementRows()
    await rejects(kwo.act(released, 'COMPLETE', { assembledQty: 20 }), SHORT)
    assert.equal(await movementRows(), rows)
  })

  test('AC-177.10 — a run that names one location is released only if that location holds the components', async () => {
    for (const p of [tumbler, box]) await receive(p.id, 100, null)
    const order = await kwo.open({ sourceLocationId: LOC.shelf.id, targetLocationId: LOC.to.id, plannedQty: 100 })
    await rejects(kwo.act(order, 'RELEASE'), SHORT)
  })

  test('AC-178.5 — sets are disassembled only from a location that holds them', async () => {
    await receive(giftSet.id, 10, null)
    const before = await onHand(giftSet.id)
    await rejects(run('inventory.de-kit', { recipeId: recipe.id, quantity: 10, sourceLocationId: LOC.shelf.id, targetLocationId: LOC.from.id }), SHORT)
    assert.equal(await onHand(giftSet.id), before)
    await run('inventory.de-kit', { recipeId: recipe.id, quantity: 10, targetLocationId: LOC.from.id })
    assert.equal(await onHand(giftSet.id), before - 10)
  })
})
