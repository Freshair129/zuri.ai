// @req FR-299 — POS below 768px is four steps (products, cart, payment, result):
//   the result is what the cashier sees, Back closes one step, the cart survives
//   moving between steps and a lost answer does not invite a blind resend.
// @req FR-183 — the same checkout: the cashier types each unit price, cash is
//   verified at checkout (ADR-126) and other methods stay pending.
// @spec ADR-125 D4, D5, D7; ADR-126
// @tested tests/e2e/fr299-mobile-pos.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
const CHECKOUT_URL = /\/api\/commerce\/pos\/checkout$/

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const level = (page) => page.evaluate(() => window.history.state?.zuriLayer || 0)

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.querySelector('main'), ...document.querySelectorAll('[role="dialog"], [role="dialog"] .overflow-y-auto')]
    return Math.max(...boxes.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

/** A Business with one branch, one warehouse, two stocked SKUs and one empty one. */
async function prepareFixture() {
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const business = await prisma.business.create({ data: { code: `E2E-MPOS-${tag}`, name: `E2E Mobile POS ${tag}`, tenantId: tenant.id } })
  const scope = { tenantId: tenant.id, businessId: business.id }
  await prisma.membership.create({ data: { personId: owner.id, ...scope, role: 'OWNER', status: 'ACTIVE', domainKeysJson: JSON.stringify(['commerce', 'inventory']) } })
  await prisma.branch.create({ data: { code: `MP-BR-${tag}`, name: 'สาขาหลัก', ...scope } })
  const location = await prisma.warehouseLocation.create({ data: { code: `MP-LOC-${tag}`, ...scope, name: 'คลังหลัก', type: 'TH_FINISHED_GOODS', isVirtual: false } })
  const category = await prisma.inventoryCategory.create({ data: { code: `MP-CAT-${tag}`, ...scope, nameTh: 'หมวด POS', nameEn: 'POS' } })
  const master = await prisma.productMaster.create({ data: { code: `MP-PM-${tag}`, ...scope, categoryId: category.id, nameTh: 'สินค้า POS', nameEn: 'POS item' } })
  const sku = (code, name) => prisma.product.create({ data: { code: `${code}-${tag}`, ...scope, productMasterId: master.id, name, stockPolicy: 'TRACKED', trackingMode: 'NONE', safetyStock: 0 } })
  const yogurt = await sku('MP-A', 'โยเกิร์ตถ้วย')
  const cheese = await sku('MP-B', 'ชีสแผ่น 200 ก.')
  const milk = await sku('MP-C', 'นมสด 1 ลิตร')
  for (const product of [yogurt, cheese]) {
    await prisma.stockMovement.create({ data: { ...scope, productId: product.id, kind: 'RECEIPT', quantity: 10, targetLocationId: location.id, reason: 'E2E fixture', actorId: owner.id } })
  }
  return { business, yogurt, cheese, milk }
}

async function openPos(page, fixture, width = 375) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${fixture.business.name}`, exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/commerce/pos')
}

/** Counts the checkout requests the page really sends. */
function countCheckouts(page) {
  const seen = []
  page.on('request', (r) => { if (r.method() === 'POST' && CHECKOUT_URL.test(r.url())) seen.push(r.postDataJSON()) })
  return seen
}

const card = (page, product) => page.getByTestId('pos-product').filter({ hasText: product.code })
const cartButton = (page) => page.getByRole('button', { name: /^ตะกร้า \d+ ชิ้น/ })
const screen = (page, name) => page.getByRole('dialog', { name })

test.afterAll(async () => { await prisma.$disconnect() })

test.describe('FR-299 mobile POS', () => {
  test('sells for cash in four steps and shows the change on screen', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture()
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)

    // Step 1: cards, one line of context, a sticky cart.
    await expect(card(page, fixture.yogurt)).toContainText('เหลือ 10')
    await expect(page.locator('main table')).toHaveCount(0)
    await expect(card(page, fixture.milk)).toContainText('หมด')
    await expect(page.getByRole('navigation', { name: /sections$/ })).toHaveCount(0)
    await expect(card(page, fixture.milk).getByRole('button')).toBeDisabled()
    await expect(cartButton(page)).toHaveCount(0)
    const context = page.getByRole('button', { name: /สาขาหลัก · คลังหลัก/ })
    await expect(context).toContainText('เปลี่ยน')
    await context.click()
    const sheet = screen(page, 'สาขาและคลัง')
    await expect(sheet.getByLabel('สาขา', { exact: true })).toHaveCSS('font-size', '16px')
    await expect.poll(() => level(page)).toBe(1)
    await page.goBack()
    await expect(sheet).toHaveCount(0)

    await card(page, fixture.yogurt).getByRole('button').click()
    await card(page, fixture.yogurt).getByRole('button').click()
    await card(page, fixture.cheese).getByRole('button').click()
    await expect(card(page, fixture.yogurt)).toContainText('ในตะกร้า 2')
    await expect(cartButton(page)).toContainText('ตะกร้า 3 ชิ้น')
    await page.getByLabel('ค้นหาสินค้า / SKU', { exact: true }).fill(fixture.cheese.code)
    await expect(page.getByTestId('pos-product')).toHaveCount(1)
    await page.getByLabel('ค้นหาสินค้า / SKU', { exact: true }).fill('')
    expect((await cartButton(page).boundingBox()).height).toBeGreaterThanOrEqual(48)
    await expectNoSidewaysScroll(page)
    await shot(page, '1-products')

    // Step 2: the price is never filled in, and the sale waits for it.
    await cartButton(page).click()
    const cart = screen(page, 'ตะกร้า (2 รายการ)')
    await expect(cart.getByLabel('ราคา/หน่วย 1', { exact: true })).toHaveValue('')
    await expect(cart.getByLabel('ราคา/หน่วย 1', { exact: true })).toHaveCSS('font-size', '16px')
    await cart.getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await expect(cart).toContainText('กรอกราคาก่อนรับเงิน')
    await expect(cart.getByRole('button', { name: 'กรอกราคาให้ครบ', exact: true })).toBeDisabled()
    await expectNoSidewaysScroll(page)
    await shot(page, '2-cart')
    await cart.getByLabel('ราคา/หน่วย 2', { exact: true }).fill('50')
    await cart.getByRole('button', { name: 'เพิ่มจำนวน 2', exact: true }).click()
    await cart.getByRole('button', { name: 'ลดจำนวน 2', exact: true }).click()
    await expect(cart.getByLabel('จำนวน 2', { exact: true })).toHaveValue('1')
    await cart.getByRole('button', { name: 'ส่วนลด / รายละเอียด 2', exact: true }).click()
    await cart.getByLabel('ส่วนลด 2', { exact: true }).fill('5')
    await cart.getByRole('button', { name: /^รับเงิน/ }).click()

    // Step 3: buttons, not a dropdown; quick amounts; change.
    const pay = screen(page, 'รับเงิน')
    await expect(pay).toContainText('฿135.00')
    await expect(pay.getByRole('button', { name: 'เงินสด', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(pay.locator('select')).toHaveCount(0)
    const confirm = pay.getByRole('button', { name: /^บันทึกการขาย/ })
    await expect(confirm).toBeDisabled()
    await expect(pay.getByLabel('อ้างอิงธนาคาร (ถ้ามี)', { exact: true })).toHaveCount(0)
    await pay.getByRole('button', { name: 'พอดี', exact: true }).click()
    await expect(pay.getByLabel('รับเงินสด', { exact: true })).toHaveValue('135')
    for (const amount of ['฿140', '฿200', '฿500']) await expect(pay.getByRole('button', { name: amount, exact: true })).toBeVisible()
    await pay.getByRole('button', { name: '฿200', exact: true }).click()
    await expect(pay.getByTestId('pos-change')).toHaveText('฿65.00')
    await pay.getByRole('button', { name: 'อ้างอิงธนาคาร / หมายเหตุ / ป้าย terminal' }).click()
    await pay.getByLabel('หมายเหตุ (ถ้ามี)', { exact: true }).fill('หน้าร้าน')
    await expectNoSidewaysScroll(page)
    await shot(page, '3-pay')

    // Back: payment, cart, products. Nothing typed is lost.
    await expect.poll(() => level(page)).toBe(2)
    await page.goBack()
    await expect(cart.getByLabel('ราคา/หน่วย 2', { exact: true })).toHaveValue('50')
    await page.goBack()
    await expect(cart).toHaveCount(0)
    await expect(page).toHaveURL(/\/commerce\/pos$/)
    expect(await level(page)).toBe(0)
    await expect(cartButton(page)).toContainText('฿135.00')
    await cartButton(page).click()
    await cart.getByRole('button', { name: /^รับเงิน/ }).click()
    await expect(pay.getByLabel('รับเงินสด', { exact: true })).toHaveValue('200')

    // Step 4: two taps before the button repaints make one sale.
    await confirm.evaluate((b) => { b.click(); b.click() })
    const done = screen(page, 'บันทึกการขายแล้ว')
    await expect(done.getByTestId('pos-change')).toHaveText('฿65.00')
    await expect(done.getByTestId('pos-change')).toBeInViewport({ ratio: 1 })
    await expect(done.getByRole('status')).toHaveText('ยืนยันแล้ว')
    await expect(done.getByRole('status')).toBeInViewport({ ratio: 1 })
    await expect(done).toContainText('รับมา ฿200.00 · ยอด ฿135.00')
    await expect(done).toContainText(/ORD-\d{8}-\d{3}/)
    expect(checkouts).toHaveLength(1)
    expect(checkouts[0]).toMatchObject({ payment: { method: 'CASH', receivedAmount: 200, note: 'หน้าร้าน' } })
    expect(checkouts[0].lines).toMatchObject([{ qty: 2, unitPrice: 45 }, { qty: 1, unitPrice: 50, discount: 5 }])
    await expectNoSidewaysScroll(page)
    await shot(page, '4-result-cash')

    await done.getByRole('button', { name: 'ขายบิลต่อไป', exact: true }).click()
    await expect(done).toHaveCount(0)
    await expect(cartButton(page)).toHaveCount(0)
    await expect(card(page, fixture.yogurt)).toContainText('เหลือ 8')
    await expect.poll(() => level(page)).toBe(0)
  })

  test('keeps a non-cash sale pending, and a lost answer is checked before resending', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture()
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)
    let answer = 'refuse'
    await page.route(CHECKOUT_URL, async (route) => {
      if (answer === 'refuse') return route.fulfill({ status: 422, json: { error: 'WAREHOUSE_LOCATION_NOT_FOUND' } })
      if (answer === 'lost') return route.abort()
      return route.continue()
    })

    await card(page, fixture.yogurt).getByRole('button').click()
    await cartButton(page).click()
    const cart = screen(page, 'ตะกร้า (1 รายการ)')
    await cart.getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await cart.getByRole('button', { name: /^รับเงิน/ }).click()
    const pay = screen(page, 'รับเงิน')
    await pay.getByRole('button', { name: 'โอน', exact: true }).click()
    await expect(pay.getByLabel('รับเงินสด', { exact: true })).toHaveCount(0)
    await expect(pay).toContainText('รอตรวจสอบ')
    const confirm = pay.getByRole('button', { name: /^บันทึกการขาย/ })

    // A refusal saved nothing: the cart and the button stay.
    await confirm.click()
    await expect(pay.getByRole('alert')).toContainText('บันทึกการขายไม่สำเร็จ')
    await expect(confirm).toBeEnabled()

    // No answer at all: the sale may exist, so sending again is a deliberate step.
    answer = 'lost'
    await confirm.click()
    await expect(pay).toContainText('ยังไม่ทราบว่าการขายถูกบันทึกแล้วหรือไม่')
    await expect(confirm).toBeDisabled()
    await expect(pay.getByRole('link', { name: 'ดูรายการคำสั่งซื้อ' })).toHaveAttribute('target', '_blank')
    await expectNoSidewaysScroll(page)
    await shot(page, '3-pay-unsure')
    // Leaving the step and returning does not lift the block.
    await page.goBack()
    await expect(cart.getByLabel('ราคา/หน่วย 1', { exact: true })).toHaveValue('45')
    await cart.getByRole('button', { name: /^รับเงิน/ }).click()
    await expect(confirm).toBeDisabled()
    await pay.getByRole('button', { name: /^ตรวจแล้วไม่มีการขายนี้/ }).click()

    answer = 'ok'
    await confirm.click()
    const done = screen(page, 'บันทึกการขายแล้ว')
    await expect(done.getByRole('status')).toHaveText('รอตรวจสอบ')
    await expect(done.getByRole('status')).toBeInViewport({ ratio: 1 })
    await expect(done.getByTestId('pos-change')).toHaveCount(0)
    expect(checkouts).toHaveLength(3)
    await expectNoSidewaysScroll(page)
    await shot(page, '5-result-pending')
    await expect.poll(() => level(page)).toBe(1)
    await page.goBack()
    await expect(done).toHaveCount(0)
    await expect(cartButton(page)).toHaveCount(0)
  })

  test('shows the PromptPay QR across the screen while the sale stays pending', async ({ page }) => {
    test.setTimeout(120000)
    const fixture = await prepareFixture()
    await prisma.businessBillingProfile.create({ data: { tenantId: fixture.business.tenantId, businessId: fixture.business.id, promptPayProvider: 'PROMPTPAY', promptPayTargetType: 'MOBILE', promptPayTarget: '0812345678', promptPayActive: true, promptPayVerifiedAt: new Date('2026-01-02T00:00:00Z') } })
    await openPos(page, fixture)
    await card(page, fixture.cheese).getByRole('button').click()
    await cartButton(page).click()
    await screen(page, 'ตะกร้า (1 รายการ)').getByLabel('ราคา/หน่วย 1', { exact: true }).fill('135')
    await screen(page, 'ตะกร้า (1 รายการ)').getByRole('button', { name: /^รับเงิน/ }).click()
    await screen(page, 'รับเงิน').getByRole('button', { name: 'QR', exact: true }).click()
    await screen(page, 'รับเงิน').getByRole('button', { name: /^บันทึกการขาย/ }).click()
    const done = screen(page, 'บันทึกการขายแล้ว')
    const qr = done.getByRole('img', { name: /PromptPay QR/ })
    await expect(qr).toBeInViewport({ ratio: 1 })
    expect((await qr.boundingBox()).width).toBeGreaterThanOrEqual(260)
    await expect(done.getByRole('status')).toHaveText('รอตรวจสอบ')
    await expectNoSidewaysScroll(page)
    await shot(page, '5-result-qr')
  })

  /** One SKU in the cart at the given price, on the payment step. */
  async function toPayment(page, fixture, price = '45') {
    await card(page, fixture.yogurt).getByRole('button').click()
    await cartButton(page).click()
    const cart = screen(page, 'ตะกร้า (1 รายการ)')
    await cart.getByLabel('ราคา/หน่วย 1', { exact: true }).fill(price)
    await cart.getByRole('button', { name: /^รับเงิน/ }).click()
    return screen(page, 'รับเงิน')
  }
  const UNSURE = 'ยังไม่ทราบว่าการขายถูกบันทึกแล้วหรือไม่'
  const SAVED = 'การขายถูกบันทึกแล้ว ล้างตะกร้า'
  const desktopCheckout = (page) => page.getByRole('button', { name: /Checkout · บันทึกการขาย|กำลังบันทึก/ })

  test('takes exact cash for amounts that do not add up in binary', async ({ page }) => {
    test.setTimeout(120000)
    const fixture = await prepareFixture()
    await openPos(page, fixture)
    await card(page, fixture.yogurt).getByRole('button').click()
    await card(page, fixture.cheese).getByRole('button').click()
    await cartButton(page).click()
    const cart = screen(page, 'ตะกร้า (2 รายการ)')
    await cart.getByLabel('ราคา/หน่วย 1', { exact: true }).fill('1.10')
    await cart.getByLabel('ราคา/หน่วย 2', { exact: true }).fill('2.20')
    await cart.getByRole('button', { name: /^รับเงิน/ }).click()
    const pay = screen(page, 'รับเงิน')
    await pay.getByRole('button', { name: 'พอดี', exact: true }).click()
    await expect(pay).not.toContainText('ยังขาด')
    await expect(pay.getByTestId('pos-change')).toHaveText('฿0.00')
    await pay.getByLabel('รับเงินสด', { exact: true }).fill('3.30')
    await pay.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(screen(page, 'บันทึกการขายแล้ว').getByTestId('pos-change')).toHaveText('฿0.00')
  })

  test('does not let the desktop console resend a sale that got no answer', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture()
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)
    await page.route(CHECKOUT_URL, (route) => route.abort())
    const pay = await toPayment(page, fixture)
    await pay.getByRole('button', { name: 'โอน', exact: true }).click()
    await pay.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(pay).toContainText(UNSURE)

    // Rotating a tablet to landscape swaps the tree, not the doubt.
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(page.getByRole('heading', { name: 'POS checkout', exact: true })).toBeVisible()
    await expect(page.getByText(UNSURE)).toBeVisible()
    await expect(page.getByRole('link', { name: 'ดูรายการคำสั่งซื้อ' })).toHaveAttribute('target', '_blank')
    await expect(page.getByRole('button', { name: SAVED, exact: true })).toBeVisible()
    await expect(desktopCheckout(page)).toBeDisabled()
    expect(checkouts).toHaveLength(1)
    await shot(page, 'desktop-unsure')
    await page.getByRole('button', { name: /^ตรวจแล้วไม่มีการขายนี้/ }).click()
    await expect(desktopCheckout(page)).toBeEnabled()
  })

  test('clears the cart when the unanswered sale turns out to be saved', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture()
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)
    // The server saves the sale; only the answer is lost.
    await page.route(CHECKOUT_URL, async (route) => { await route.fetch(); await route.abort() })
    const pay = await toPayment(page, fixture)
    await pay.getByRole('button', { name: 'พอดี', exact: true }).click()
    await pay.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(pay).toContainText(UNSURE)
    await shot(page, '3-pay-unsure')
    await pay.getByRole('button', { name: SAVED, exact: true }).click()
    await expect(pay).toHaveCount(0)
    await expect(cartButton(page)).toHaveCount(0)
    await expect(card(page, fixture.yogurt)).toContainText('เหลือ 9')
    await expect.poll(() => level(page)).toBe(0)
    expect(checkouts).toHaveLength(1)
    // Nothing of the old sale is left in the next one.
    await expect((await toPayment(page, fixture)).getByLabel('รับเงินสด', { exact: true })).toHaveValue('')
    await expect(page.getByText(UNSURE)).toHaveCount(0)
  })

  test('holds the cart and the step while a sale is saving, then shows the refusal', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await prepareFixture()
    await openPos(page, fixture)
    let release
    const held = new Promise((resolve) => { release = resolve })
    await page.route(CHECKOUT_URL, async (route) => {
      await held
      await route.fulfill({ status: 422, json: { error: 'WAREHOUSE_LOCATION_NOT_FOUND' } })
    })
    const pay = await toPayment(page, fixture)
    await pay.getByRole('button', { name: 'พอดี', exact: true }).click()
    await pay.getByRole('button', { name: 'อ้างอิงธนาคาร / หมายเหตุ / ป้าย terminal' }).click()
    await pay.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(pay.getByRole('button', { name: 'กำลังบันทึก…' })).toBeDisabled()

    // Back, however often, neither leaves the step nor the page.
    for (let press = 0; press < 3; press += 1) {
      await page.goBack()
      await expect.poll(() => level(page)).toBe(2)
    }
    await pay.getByRole('button', { name: 'ย้อนกลับ', exact: true }).click()
    await expect(pay).toBeVisible()
    await expect(page).toHaveURL(/\/commerce\/pos$/)

    // The desktop tree cannot change the cart either.
    await page.setViewportSize({ width: 1280, height: 812 })
    const row = page.getByRole('row').filter({ hasText: fixture.cheese.code })
    await expect(row.getByRole('button', { name: 'เพิ่ม', exact: true })).toBeDisabled()
    await expect(page.getByLabel('ราคา/หน่วย 1', { exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'ลบรายการ 1', exact: true })).toBeDisabled()

    await page.setViewportSize({ width: 375, height: 812 })
    release()
    const refusal = pay.getByRole('alert')
    await expect(refusal).toContainText('บันทึกการขายไม่สำเร็จ')
    await expect(refusal).not.toContainText('โหลดข้อมูลล่าสุดไม่สำเร็จ')
    await expect(refusal.getByText('บันทึกการขายไม่สำเร็จ')).toBeInViewport({ ratio: 1 })
    await page.goBack()
    await expect(screen(page, 'ตะกร้า (1 รายการ)')).toBeVisible()
  })

  test('leaves the desktop console as it was', async ({ page }) => {
    test.setTimeout(120000)
    const fixture = await prepareFixture()
    await openPos(page, fixture, 1280)
    await expect(page.getByRole('heading', { name: 'POS checkout', exact: true })).toBeVisible()
    const row = page.getByRole('row').filter({ hasText: fixture.yogurt.code })
    await row.getByRole('button', { name: 'เพิ่ม', exact: true }).click()
    await expect(page.getByLabel('ราคา/หน่วย 1', { exact: true })).toBeVisible()
    await expect(page.getByLabel('ช่องทางชำระ', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Checkout · บันทึกการขาย/ })).toBeDisabled()
    await expect(page.getByTestId('pos-product')).toHaveCount(0)
    await expect(cartButton(page)).toHaveCount(0)
    await shot(page, 'desktop')
  })
})
