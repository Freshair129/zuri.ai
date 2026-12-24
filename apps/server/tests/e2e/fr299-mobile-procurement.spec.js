// @req FR-299 — Procurement below 768px: cards instead of tables, full-screen
//   create, detail and receive views, Back closes one view, and a write whose
//   answer never arrived is checked before it can be sent again.
// @req FR-164, FR-165 — the same supplier, purchase-order and receipt writes.
// @req FR-196 — self-receipt stays an explicit, per-receipt tick.
// @spec ADR-125 D4, D5, D7; ADR-066 — presentation only.
// @tested tests/e2e/fr299-mobile-procurement.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
const PO_URL = /\/api\/procurement\/purchase-orders$/
const GRN_URL = /\/api\/procurement\/purchase-orders\/[^/]+\/receipts$/
const SUPPLIER_URL = /\/api\/procurement\/suppliers$/
const UNSURE = 'ยังไม่ทราบว่าบันทึกแล้วหรือไม่'
const NOT_SAVED = /^ตรวจแล้วไม่มี/
const SAVED = 'บันทึกแล้ว ล้างฟอร์ม'
const WAITING = 'กำลังบันทึกรายการก่อนหน้าอยู่'

/** Follow the block's "go and check" link into its own tab, at phone size. */
async function checkTab(page, name) {
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name, exact: true }).click()])
  await tab.setViewportSize({ width: 375, height: 812 })
  return tab
}

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const level = (page) => page.evaluate(() => window.history.state?.zuriLayer || 0)
const screen = (page, name) => page.getByRole('dialog', { name })

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.querySelector('main'), ...document.querySelectorAll('[role="dialog"], [role="dialog"] .overflow-y-auto')]
    return Math.max(...boxes.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

/** Every control inside `scope` is at least 44px tall and every text control uses 16px. */
async function expectTouchSizes(scope) {
  const bad = await scope.evaluate((root) => [...root.querySelectorAll('button, a[href], input, select, textarea')]
    .filter((el) => el.offsetParent !== null)
    .map((el) => {
      const box = (el.type === 'checkbox' ? el.closest('label') : el).getBoundingClientRect()
      const text = el.matches('input:not([type="checkbox"]), select, textarea')
      const small = box.height < 44 || (text && parseFloat(getComputedStyle(el).fontSize) < 16)
      return small ? `${el.tagName} ${el.getAttribute('aria-label') || el.textContent} ${box.height}` : null
    })
    .filter(Boolean))
  expect(bad).toEqual([])
}

/** A Business with one warehouse and one LOT-tracked SKU. */
async function prepareFixture({ supplier = false, order = false } = {}) {
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const business = await prisma.business.create({ data: { code: `E2E-MPO-${tag}`, name: `E2E Mobile PO ${tag}`, tenantId: tenant.id } })
  const scope = { tenantId: tenant.id, businessId: business.id }
  await prisma.membership.create({ data: { personId: owner.id, ...scope, role: 'OWNER', status: 'ACTIVE', domainKeysJson: JSON.stringify(['procurement', 'inventory']) } })
  await prisma.warehouseLocation.create({ data: { code: `MPO-LOC-${tag}`, ...scope, name: 'คลังหลัก', type: 'TH_FINISHED_GOODS', isVirtual: false } })
  const category = await prisma.inventoryCategory.create({ data: { code: `MPO-CAT-${tag}`, ...scope, nameTh: 'หมวดจัดซื้อ', nameEn: 'Buy' } })
  const master = await prisma.productMaster.create({ data: { code: `MPO-PM-${tag}`, ...scope, categoryId: category.id, nameTh: 'สินค้าจัดซื้อ', nameEn: 'Buy item' } })
  const milk = await prisma.product.create({ data: { code: `MPO-MILK-${tag}`, ...scope, productMasterId: master.id, name: 'นมสด 1 ลิตร', stockPolicy: 'TRACKED', trackingMode: 'LOT', safetyStock: 0 } })
  const fixture = { business, milk, tag }
  if (supplier || order) fixture.supplier = await prisma.supplier.create({ data: { code: `SUP-${tag}`, ...scope, name: 'ฟาร์มตัวอย่าง' } })
  return fixture
}

async function open(page, fixture, target, width = 375) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${fixture.business.name}`, exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto(target)
}

/** Counts the requests the page really sends. */
function countPosts(page, pattern) {
  const seen = []
  page.on('request', (r) => { if (r.method() === 'POST' && pattern.test(r.url())) seen.push(r.postDataJSON()) })
  return seen
}

const orderCards = (page) => page.getByTestId('po-card')
const tabs = (page) => page.getByRole('navigation', { name: 'Views' })
const attestation = (scope) => scope.getByRole('checkbox', { name: /ด้วยตนเอง$/ })

async function fillOrder(create, fixture, qty = '24', cost = '32') {
  await create.getByLabel('ผู้ขาย', { exact: true }).selectOption({ label: `${fixture.supplier.code} · ${fixture.supplier.name}` })
  await create.getByLabel('สินค้า 1', { exact: true }).selectOption({ label: `${fixture.milk.code} · ${fixture.milk.name}` })
  await create.getByLabel('จำนวน 1', { exact: true }).fill(qty)
  await create.getByLabel('ต้นทุน 1', { exact: true }).fill(cost)
}

/** A sent order of 24 boxes, made through the API as the signed-in owner. */
async function sentOrder(page, fixture) {
  const created = await page.request.post('/api/procurement/purchase-orders', { data: { businessId: fixture.business.id, supplierId: fixture.supplier.id, lines: [{ productId: fixture.milk.id, qty: 24, unitCost: 32 }] } })
  expect(created.ok(), await created.text()).toBe(true)
  const order = await created.json()
  const sent = await page.request.patch(`/api/procurement/purchase-orders/${order.id}`, { data: { action: 'SEND', version: order.version } })
  expect(sent.ok()).toBe(true)
  return order
}

test.afterAll(async () => { await prisma.$disconnect() })

test.describe('FR-299 mobile procurement', () => {
  test('adds a supplier, orders, and receives in two parts with lot and expiry', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture()
    await open(page, fixture, '/procurement')
    const receipts = countPosts(page, GRN_URL)

    // Overview: cards and one row of tabs; the supplier form is its own screen.
    await expect(page.getByRole('heading', { name: 'จัดซื้อและผู้ขาย', exact: true })).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: /sections$/ })).toHaveCount(0)
    await expect(page.getByLabel('รหัสผู้ขาย', { exact: true })).toHaveCount(0)
    await expect(tabs(page)).toContainText('ใบสั่งซื้อ')
    await page.getByRole('button', { name: 'เพิ่มผู้ขาย', exact: true }).click()
    const form = screen(page, 'ผู้ขายใหม่')
    await expect.poll(() => level(page)).toBe(1)
    await expectTouchSizes(form)
    await page.goBack()
    await expect(form).toHaveCount(0)
    await expect(page).toHaveURL(/\/procurement$/)

    await page.getByRole('button', { name: 'เพิ่มผู้ขาย', exact: true }).click()
    const code = `SUP-${fixture.tag}`
    await form.getByLabel('รหัสผู้ขาย', { exact: true }).fill(code)
    await form.getByLabel('ชื่อผู้ขาย', { exact: true }).fill('ฟาร์มตัวอย่าง')
    await form.getByLabel('โทรศัพท์', { exact: true }).fill('080-000-0000')
    await form.getByLabel('Lead time (วัน)', { exact: true }).fill('3')
    await form.getByRole('button', { name: 'สร้างผู้ขาย', exact: true }).click()
    await expect(form).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText(`สร้างผู้ขาย ${code} แล้ว`)
    const supplierCard = page.getByTestId('supplier-card').filter({ hasText: code })
    await expect(supplierCard).toContainText('ส่งใน 3 วัน')
    await expectNoSidewaysScroll(page)
    await shot(page, '10-overview')
    fixture.supplier = { code, name: 'ฟาร์มตัวอย่าง' }

    // The code is taken: a refusal shows beside the button and keeps the typing.
    await page.getByRole('button', { name: 'เพิ่มผู้ขาย', exact: true }).click()
    await form.getByLabel('รหัสผู้ขาย', { exact: true }).fill(code)
    await form.getByLabel('ชื่อผู้ขาย', { exact: true }).fill('ซ้ำ')
    await form.getByRole('button', { name: 'สร้างผู้ขาย', exact: true }).click()
    await expect(form.getByRole('alert')).toContainText('รหัสผู้ขายนี้มีอยู่แล้ว')
    await expect(form.getByRole('alert')).toBeInViewport()
    await expect(form.getByLabel('ชื่อผู้ขาย', { exact: true })).toHaveValue('ซ้ำ')
    await page.goBack()

    // Purchase orders: filter chips and cards; creating is its own screen.
    await tabs(page).getByRole('link', { name: 'ใบสั่งซื้อ', exact: true }).click()
    await expect(page).toHaveURL(/\/procurement\/purchase-orders$/)
    await expect(page.getByRole('button', { name: /^ที่เปิดอยู่ 0$/ })).toBeVisible()
    await expect(page.getByLabel('ผู้ขาย', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true }).click()
    const create = screen(page, 'ใบสั่งซื้อใหม่')
    await fillOrder(create, fixture)
    await create.getByRole('button', { name: '+ เพิ่มรายการ', exact: true }).click()
    await create.getByRole('button', { name: 'ลบรายการ 2', exact: true }).click()
    await expect(create.getByRole('button', { name: 'สร้างใบสั่งซื้อ · ฿768.00', exact: true })).toBeEnabled()
    await expectTouchSizes(create)
    await expectNoSidewaysScroll(page)
    await shot(page, '9-po-create')
    await create.getByRole('button', { name: /^สร้างใบสั่งซื้อ/ }).click()
    await expect(create).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText(/สร้างใบสั่งซื้อ PO-\d{8}-\d{3} ยอดรวม 768\.00 บาท/)
    await expect(orderCards(page)).toHaveCount(1)
    const poCode = (await orderCards(page).textContent()).match(/PO-\d{8}-\d{3}/)[0]
    await expect(orderCards(page)).toContainText('ร่าง')
    await expect(page.locator('main table')).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    await shot(page, '6-po-list')

    // Detail: the one primary action follows the status.
    await orderCards(page).click()
    const detail = screen(page, poCode)
    await detail.getByRole('button', { name: 'ส่งให้ผู้ขาย', exact: true }).click()
    await expect(detail).toContainText('ส่งผู้ขายแล้ว')
    await expect(detail).toContainText('24 × ฿32.00 · รับแล้ว 0')
    await expectTouchSizes(detail)
    await expectNoSidewaysScroll(page)
    await shot(page, '7-po-detail')
    await detail.getByRole('button', { name: 'รับของ', exact: true }).click()

    // Receive: nothing is filled in until the user acts.
    const receive = screen(page, `รับของ · ${poCode}`)
    await expect.poll(() => level(page)).toBe(2)
    const qty = receive.getByLabel('จำนวนรับ นมสด 1 ลิตร', { exact: true })
    await expect(qty).toHaveValue('')
    const save = receive.getByRole('button', { name: 'บันทึกรับของ', exact: true })
    await expect(save).toBeDisabled()
    await qty.fill('25')
    await expect(receive).toContainText('รับได้ไม่เกิน 24')
    await expect(save).toBeDisabled()
    await qty.fill('10')
    await receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-2026-12')
    await receive.getByLabel('วันหมดอายุ นมสด 1 ลิตร', { exact: true }).fill('2027-01-31')
    await receive.getByLabel('เลขที่ใบส่งของ', { exact: true }).fill('INV-889')
    await expect(attestation(receive)).not.toBeChecked()

    // FR-196: refused without the tick; the typing stays.
    await save.click()
    await expect(receive.getByRole('alert')).toContainText('ให้ผู้ใช้อื่นบันทึกรับของ')
    await expect(receive.getByRole('alert')).toBeInViewport()
    await expect(qty).toHaveValue('10')
    await expect(receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true })).toHaveValue('LOT-2026-12')
    await attestation(receive).check()
    await expectTouchSizes(receive)
    await expectNoSidewaysScroll(page)
    await shot(page, '8-receive')
    await save.evaluate((b) => { b.click(); b.click() })
    await expect(receive).toHaveCount(0)
    await expect(detail.getByRole('status')).toContainText('รับบางส่วน')
    await expect(detail).toContainText('รับแล้ว 10')
    expect(receipts).toHaveLength(2)
    expect(receipts[1]).toMatchObject({ selfVerifyAttested: true, supplierReference: 'INV-889', lines: [{ qty: 10, lotCode: 'LOT-2026-12', expiresAt: '2027-01-31' }] })
    await detail.getByRole('button', { name: 'ใบรับของ (1)', exact: true }).click()
    await expect(detail).toContainText('Lot LOT-2026-12')

    // Back: detail, then the list. No URL was added.
    await expect.poll(() => level(page)).toBe(1)
    await page.goBack()
    await expect(detail).toHaveCount(0)
    await expect(page).toHaveURL(/\/procurement\/purchase-orders$/)
    expect(await level(page)).toBe(0)

    // The receipts tab uses the same form.
    await tabs(page).getByRole('link', { name: 'ใบรับสินค้า', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'รับสินค้า', exact: true })).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(0)
    await expect(page.getByTestId('grn-card')).toHaveCount(1)
    await expectNoSidewaysScroll(page)
    await shot(page, '10-receipts')
    await page.getByTestId('receivable-card').filter({ hasText: poCode }).click()
    await expect(qty).toHaveValue('')
    await expect(attestation(receive)).not.toBeChecked()

    // The same lot with another expiry is refused, in Thai, with the typing kept.
    await receive.getByRole('button', { name: 'รับครบ 14', exact: true }).click()
    await expect(qty).toHaveValue('14')
    await receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-2026-12')
    await receive.getByLabel('วันหมดอายุ นมสด 1 ลิตร', { exact: true }).fill('2027-02-28')
    await attestation(receive).check()
    await save.click()
    await expect(receive.getByRole('alert')).toContainText('มีวันหมดอายุเป็นวันอื่นอยู่แล้ว')
    await expect(qty).toHaveValue('14')
    await receive.getByLabel('วันหมดอายุ นมสด 1 ลิตร', { exact: true }).fill('2027-01-31')
    await save.click()
    await expect(receive).toHaveCount(0)
    const voucher = screen(page, /^ใบรับสินค้า GRN-/)
    await expect(voucher).toContainText('สินค้านับสต๊อก')
    await expect(voucher).toContainText('LOT-2026-12')
    await expect(voucher.getByRole('button', { name: 'พิมพ์ใบรับสินค้า', exact: true })).toBeVisible()
    await expectNoSidewaysScroll(page)
    await shot(page, '10-voucher')
    // Printing shows the voucher even though the screen itself is phone-only.
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('.receipt-print')).toBeVisible()
    await page.emulateMedia({ media: 'screen' })
    await page.goBack()
    await expect(voucher).toHaveCount(0)
    await expect(page.getByTestId('grn-card')).toHaveCount(2)
    await expect(page.getByTestId('receivable-card').filter({ hasText: poCode })).toHaveCount(0)
    const movements = await prisma.stockMovement.findMany({ where: { businessId: fixture.business.id } })
    expect(movements.reduce((sum, m) => sum + m.quantity, 0)).toBe(24)

    // A fully received order leaves the open list, and does not pop open later.
    await tabs(page).getByRole('link', { name: 'ใบสั่งซื้อ', exact: true }).click()
    await expect(orderCards(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'ทั้งหมด', exact: true }).click()
    await expect(orderCards(page)).toContainText('รับของครบแล้ว')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // The overview now shows the newest receipts as cards.
    await tabs(page).getByRole('link', { name: 'ภาพรวม', exact: true }).click()
    await expect(page.getByTestId('grn-card')).toHaveCount(2)
    await supplierCard.getByRole('button', { name: `ตัวเลือกผู้ขาย ${code}`, exact: true }).click()
    const sheet = screen(page, 'ฟาร์มตัวอย่าง')
    await sheet.getByRole('button', { name: 'เก็บถาวร', exact: true }).click()
    await expect(supplierCard).toContainText('เก็บถาวร')
  })

  test('does not invite a blind resend when a purchase order gets no answer', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ supplier: true })
    await open(page, fixture, '/procurement/purchase-orders')
    const posts = countPosts(page, PO_URL)
    // The server saves the order; only the answer is lost.
    await page.route(PO_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      return route.abort()
    })
    await page.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true }).click()
    const create = screen(page, 'ใบสั่งซื้อใหม่')
    await fillOrder(create, fixture)
    const save = create.getByRole('button', { name: /^สร้างใบสั่งซื้อ ·/ })
    await save.click()
    await expect(create).toContainText(UNSURE)
    await expect(save).toBeDisabled()
    await expect(create.getByRole('link', { name: 'ดูรายการใบสั่งซื้อ' })).toHaveAttribute('target', '_blank')
    await expect(create.getByLabel('ต้นทุน 1', { exact: true })).toHaveValue('32')
    await expectNoSidewaysScroll(page)
    await shot(page, '9-po-create-unsure')

    // Rotating swaps the tree, not the doubt.
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(page.getByRole('heading', { name: 'ใบสั่งซื้อ (Purchase Orders)', exact: true })).toBeVisible()
    await expect(page.getByText(UNSURE)).toBeVisible()
    await expect(page.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true })).toBeDisabled()
    await shot(page, 'desktop-po-unsure')
    // Nor does a reload.
    await page.reload()
    await expect(page.getByText(UNSURE)).toBeVisible()
    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page.getByText(UNSURE)).toBeVisible()
    await expect(orderCards(page)).toHaveCount(1)
    await page.getByRole('button', { name: 'บันทึกแล้ว ล้างฟอร์ม', exact: true }).click()
    await expect(page.getByText(UNSURE)).toHaveCount(0)
    await page.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true }).click()
    await expect(create.getByLabel('ต้นทุน 1', { exact: true })).toHaveValue('')
    expect(posts).toHaveLength(1)
  })

  test('keeps the receipt block across views until the user has checked', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ order: true })
    await open(page, fixture, '/procurement')
    const order = await sentOrder(page, fixture)
    await page.goto('/procurement/purchase-orders')
    const posts = countPosts(page, GRN_URL)
    let answer = 'lost'
    await page.route(GRN_URL, async (route) => {
      if (route.request().method() === 'POST' && answer === 'lost') return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
      return route.continue()
    })
    await orderCards(page).click()
    const detail = screen(page, order.code)
    await detail.getByRole('button', { name: 'รับของ', exact: true }).click()
    const receive = screen(page, `รับของ · ${order.code}`)
    const qty = receive.getByLabel('จำนวนรับ นมสด 1 ลิตร', { exact: true })
    await qty.fill('4')
    await receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-A')
    await attestation(receive).check()
    const save = receive.getByRole('button', { name: 'บันทึกรับของ', exact: true })
    await save.click()
    await expect(receive).toContainText(UNSURE)
    await expect(save).toBeDisabled()
    await expect(qty).toHaveValue('4')
    await expectNoSidewaysScroll(page)
    await shot(page, '8-receive-unsure')
    await page.goBack()
    await expect(detail).toContainText(UNSURE)

    // The receipts tab holds the same order back.
    await page.goBack()
    await tabs(page).getByRole('link', { name: 'ใบรับสินค้า', exact: true }).click()
    const card = page.getByTestId('receivable-card').filter({ hasText: order.code })
    await expect(card).toContainText('ยังไม่ทราบผล')
    await card.click()
    await expect(receive).toContainText(UNSURE)
    await qty.fill('4')
    await receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-A')
    await expect(save).toBeDisabled()
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(page.getByText(UNSURE)).toBeVisible()
    await expect(page.getByRole('button', { name: 'บันทึกรับของ', exact: true })).toBeDisabled()
    await page.setViewportSize({ width: 375, height: 812 })

    await receive.getByRole('button', { name: NOT_SAVED }).click()
    answer = 'ok'
    await attestation(receive).check()
    await save.click()
    await expect(screen(page, /^ใบรับสินค้า GRN-/)).toBeVisible()
    expect(posts).toHaveLength(2)
  })

  test('holds the receive view while a receipt is saving, then shows the refusal', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ order: true })
    await open(page, fixture, '/procurement')
    const order = await sentOrder(page, fixture)
    await page.goto('/procurement/purchase-orders')
    let release
    const held = new Promise((resolve) => { release = resolve })
    await page.route(GRN_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await held
      return route.fulfill({ status: 422, json: { error: 'PRODUCT_LOT_EXPIRY_CONFLICT' } })
    })
    await orderCards(page).click()
    await screen(page, order.code).getByRole('button', { name: 'รับของ', exact: true }).click()
    const receive = screen(page, `รับของ · ${order.code}`)
    const qty = receive.getByLabel('จำนวนรับ นมสด 1 ลิตร', { exact: true })
    await qty.fill('4')
    await receive.getByRole('button', { name: 'บันทึกรับของ', exact: true }).click()
    await expect(receive.getByRole('button', { name: 'กำลังบันทึก…' })).toBeDisabled()
    await expect(qty).toBeDisabled()

    for (let press = 0; press < 3; press += 1) {
      await page.goBack()
      await expect.poll(() => level(page)).toBe(2)
    }
    await receive.getByRole('button', { name: 'ย้อนกลับ', exact: true }).click()
    await expect(receive).toBeVisible()
    await expect(page).toHaveURL(/\/procurement\/purchase-orders$/)

    // The desktop tree cannot switch order or edit either.
    await page.setViewportSize({ width: 1280, height: 812 })
    await expect(page.getByLabel('รับเข้า 1', { exact: true })).toBeDisabled()
    await page.getByRole('button', { name: order.code, exact: true }).click()
    await expect(page.getByLabel('รับเข้า 1', { exact: true })).toHaveValue('4')
    await page.setViewportSize({ width: 375, height: 812 })

    release()
    await expect(receive.getByRole('alert')).toContainText('มีวันหมดอายุเป็นวันอื่นอยู่แล้ว')
    await expect(qty).toHaveValue('4')
    await expect(page.getByText(UNSURE)).toHaveCount(0)
    await page.goBack()
    await expect(receive).toHaveCount(0)
  })

  test('does not reopen an order that the last receipt completed', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture({ order: true })
    await open(page, fixture, '/procurement')
    const order = await sentOrder(page, fixture)
    await page.goto('/procurement/purchase-orders')
    await orderCards(page).click()
    await screen(page, order.code).getByRole('button', { name: 'รับของ', exact: true }).click()
    const receive = screen(page, `รับของ · ${order.code}`)
    await receive.getByRole('button', { name: 'รับครบ 24', exact: true }).click()
    await receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-B')
    await attestation(receive).check()
    await receive.getByRole('button', { name: 'บันทึกรับของ', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText('รับครบ')
    await expect.poll(() => level(page)).toBe(0)
    await page.getByRole('button', { name: 'ทั้งหมด', exact: true }).click()
    await expect(orderCards(page)).toContainText('รับของครบแล้ว')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('holds the same order back in the tab opened to check it', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ supplier: true })
    await open(page, fixture, '/procurement/purchase-orders')
    let release
    const held = new Promise((resolve) => { release = resolve })
    await page.route(PO_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      await held
      return route.abort()
    })
    await page.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true }).click()
    const create = screen(page, 'ใบสั่งซื้อใหม่')
    await fillOrder(create, fixture)
    await create.getByRole('button', { name: /^สร้างใบสั่งซื้อ ·/ }).click()

    // Another tab while the answer is still out: held, and it says why.
    const other = await page.context().newPage()
    await other.setViewportSize({ width: 375, height: 812 })
    await other.goto('/procurement/purchase-orders')
    await other.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true }).click()
    const second = screen(other, 'ใบสั่งซื้อใหม่')
    await fillOrder(second, fixture)
    await expect(second).toContainText(WAITING)
    await expect(second.getByRole('button', { name: /^สร้างใบสั่งซื้อ ·/ })).toBeDisabled()
    await other.close()

    release()
    await expect(create).toContainText(UNSURE)
    const tab = await checkTab(page, 'ดูรายการใบสั่งซื้อ')
    await expect(tab.getByText(UNSURE)).toBeVisible()
    await expect(orderCards(tab)).toHaveCount(1)
    // Answering there lifts the block here, and the saved form cannot be resent.
    await tab.getByRole('button', { name: SAVED, exact: true }).click()
    await expect(page.getByText(UNSURE)).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button', { name: 'สร้างใบสั่งซื้อ', exact: true }).click()
    await expect(create.getByLabel('ต้นทุน 1', { exact: true })).toHaveValue('')
  })

  test('posts only the lines that are still receivable', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ supplier: true })
    await open(page, fixture, '/procurement')
    const created = await page.request.post('/api/procurement/purchase-orders', { data: { businessId: fixture.business.id, supplierId: fixture.supplier.id, lines: [{ productId: fixture.milk.id, qty: 24, unitCost: 32 }, { description: 'ลังเปล่า', qty: 2, unitCost: 5 }] } })
    const order = await created.json()
    expect((await page.request.patch(`/api/procurement/purchase-orders/${order.id}`, { data: { action: 'SEND', version: order.version } })).ok()).toBe(true)
    await page.goto('/procurement/purchase-orders')
    const posts = countPosts(page, GRN_URL)
    let refuse = true
    await page.route(GRN_URL, async (route) => {
      if (route.request().method() === 'POST' && refuse) { refuse = false; return route.fulfill({ status: 409, json: { error: 'PROCUREMENT_RECEIPT_EXCEEDS_ORDERED' } }) }
      return route.continue()
    })
    await orderCards(page).click()
    await screen(page, order.code).getByRole('button', { name: 'รับของ', exact: true }).click()
    const receive = screen(page, `รับของ · ${order.code}`)
    await receive.getByLabel('จำนวนรับ นมสด 1 ลิตร', { exact: true }).fill('4')
    await receive.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-C')
    await receive.getByLabel('จำนวนรับ ลังเปล่า', { exact: true }).fill('2')
    await attestation(receive).check()
    const save = receive.getByRole('button', { name: 'บันทึกรับของ', exact: true })
    await save.click()
    await expect(receive.getByRole('alert')).toBeVisible()

    // Somebody else receives the crates meanwhile.
    const full = await (await page.request.get(`/api/procurement/purchase-orders/${order.id}`)).json()
    const crates = full.lines.find((l) => l.description === 'ลังเปล่า')
    expect((await page.request.post(`/api/procurement/purchase-orders/${order.id}/receipts`, { data: { selfVerifyAttested: true, lines: [{ purchaseOrderLineId: crates.id, qty: 2 }] } })).ok()).toBe(true)
    await receive.getByRole('button', { name: 'โหลดข้อมูลล่าสุด', exact: true }).click()
    await expect(receive.getByLabel('จำนวนรับ ลังเปล่า', { exact: true })).toHaveCount(0)
    await save.click()
    await expect(receive).toHaveCount(0)
    expect(posts.at(-1).lines).toMatchObject([{ qty: 4, lotCode: 'LOT-C' }])
    expect(posts.at(-1).lines).toHaveLength(1)
  })

  test('says a receipt is still saving on the other page', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ order: true })
    await open(page, fixture, '/procurement', 1280)
    const order = await sentOrder(page, fixture)
    await page.goto('/procurement/purchase-orders')
    let release
    const held = new Promise((resolve) => { release = resolve })
    const posts = countPosts(page, GRN_URL)
    await page.route(GRN_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await held
      return route.fulfill({ status: 422, json: { error: 'WAREHOUSE_LOCATION_NOT_FOUND' } })
    })
    await page.getByRole('button', { name: order.code, exact: true }).click()
    await page.getByLabel('รับเข้า 1', { exact: true }).fill('4')
    await page.getByRole('button', { name: 'บันทึกรับของ', exact: true }).click()

    await page.locator('main').getByRole('link', { name: 'ใบรับสินค้า', exact: true }).click()
    await page.getByLabel('ใบสั่งซื้อสำหรับรับสินค้า').selectOption(order.id)
    const save = page.getByRole('button', { name: 'บันทึกรับของ', exact: true })
    await expect(page.getByText(WAITING)).toBeVisible()
    await expect(save).toBeDisabled()
    release()
    await expect(page.getByText(WAITING)).toHaveCount(0)
    await expect(save).toBeEnabled()
    expect(posts).toHaveLength(1)
  })

  test('words the block truthfully after a reload and once the order has left the list', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await prepareFixture({ order: true })
    await open(page, fixture, '/procurement', 1280)
    const order = await sentOrder(page, fixture)
    await page.goto('/procurement/receipts')
    // The server saves the whole order; only the answer is lost.
    await page.route(GRN_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      return route.abort()
    })
    await page.getByLabel('ใบสั่งซื้อสำหรับรับสินค้า').selectOption(order.id)
    await page.getByLabel('จำนวนรับ นมสด 1 ลิตร', { exact: true }).fill('24')
    await page.getByLabel('Lot นมสด 1 ลิตร', { exact: true }).fill('LOT-D')
    await attestation(page).check()
    await page.getByRole('button', { name: 'บันทึกรับของ', exact: true }).click()
    const block = page.getByRole('alert').filter({ hasText: UNSURE })
    await expect(block).toContainText(order.code)

    await page.getByRole('button', { name: 'โหลดใหม่', exact: true }).click()
    await expect(page.getByRole('option', { name: new RegExp(order.code) })).toHaveCount(0)
    await expect(block).toBeVisible()
    await expect(block).not.toContainText('undefined')
    await expect(block).not.toContainText('ข้อมูลที่กรอกยังอยู่')

    // A reload loses the typing, so nothing may claim it is still there.
    await page.goto('/procurement/purchase-orders')
    await page.getByRole('button', { name: 'ทั้งหมด', exact: true }).click()
    await page.getByRole('button', { name: order.code, exact: true }).click()
    await page.reload()
    await expect(page.getByText('ข้อมูลที่กรอกยังอยู่')).toHaveCount(0)
  })

  test('asks before a supplier is sent again after a lost answer', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture()
    await open(page, fixture, '/procurement')
    await page.route(SUPPLIER_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      return route.abort()
    })
    await page.getByRole('button', { name: 'เพิ่มผู้ขาย', exact: true }).click()
    const form = screen(page, 'ผู้ขายใหม่')
    await form.getByLabel('รหัสผู้ขาย', { exact: true }).fill(`SUP-${fixture.tag}`)
    await form.getByLabel('ชื่อผู้ขาย', { exact: true }).fill('ไม่มีคำตอบ')
    const save = form.getByRole('button', { name: 'สร้างผู้ขาย', exact: true })
    await save.click()
    await expect(form).toContainText(UNSURE)
    await expect(save).toBeDisabled()
    await form.getByRole('button', { name: NOT_SAVED }).click()
    await expect(save).toBeEnabled()
    await expect(form.getByLabel('ชื่อผู้ขาย', { exact: true })).toHaveValue('ไม่มีคำตอบ')
  })

  test('leaves the desktop pages as they were', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture({ supplier: true })
    await open(page, fixture, '/procurement', 1280)
    await expect(page.getByLabel('รหัสผู้ขาย', { exact: true })).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(1)
    await expect(page.getByTestId('supplier-card')).toHaveCount(0)
    await shot(page, 'desktop-overview')
    await page.goto('/procurement/purchase-orders')
    await expect(page.getByLabel('สินค้า 1', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'ที่เปิดอยู่', exact: true })).toBeVisible()
    await expect(orderCards(page)).toHaveCount(0)
    await shot(page, 'desktop-po')
    await page.goto('/procurement/receipts')
    await expect(page.getByLabel('ใบสั่งซื้อสำหรับรับสินค้า')).toBeVisible()
    await expect(page.getByTestId('receivable-card')).toHaveCount(0)
    await shot(page, 'desktop-receipts')
  })
})
