// @req FR-300 — on /commerce/pos from 768px to 1279px: a compact header, icon
//   rail and drawer, product tiles beside a fixed cart panel whose total and
//   primary button stay visible, and no width change that loses a sale or sends
//   it twice.
// @req FR-183 — the same checkout as the phone and the desktop.
// @spec ADR-125 D8; ADR-126
// @tested tests/e2e/fr300-tablet-pos.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')
const { createPosFixture } = require('./pos-fixture')

const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
const CHECKOUT_URL = /\/api\/commerce\/pos\/checkout$/
const LANDSCAPE = { width: 1024, height: 768 }
const PORTRAIT = { width: 768, height: 1024 }
const PHONE = { width: 375, height: 812 }
const DESKTOP = { width: 1280, height: 800 }
const UNSURE = 'ยังไม่ทราบว่าการขายถูกบันทึกแล้วหรือไม่'
const SAVED = 'การขายถูกบันทึกแล้ว ล้างตะกร้า'

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})

async function openPos(page, fixture, viewport = LANDSCAPE) {
  await page.setViewportSize(viewport)
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${fixture.business.name}`, exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/commerce/pos')
}

function countCheckouts(page) {
  const seen = []
  page.on('request', (r) => { if (r.method() === 'POST' && CHECKOUT_URL.test(r.url())) seen.push(r.postDataJSON()) })
  return seen
}

const tile = (page, product) => page.getByTestId('pos-product').filter({ hasText: product.code })
const panel = (page) => page.getByRole('complementary', { name: 'แผงการขาย' })
const rail = (page) => page.getByRole('navigation', { name: 'เมนูด่วน' })
const domainBar = (page) => page.getByRole('navigation', { name: 'Domains' })
const toPay = (page) => panel(page).getByRole('button', { name: /^รับเงิน/ })
const confirm = (page) => panel(page).getByRole('button', { name: /^บันทึกการขาย|^กำลังบันทึก/ })

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => Math.max(...[document.documentElement, document.querySelector('main')]
    .map((el) => el.scrollWidth - el.clientWidth)))
  expect(overflow).toBeLessThanOrEqual(1)
}

/** Every control a finger can reach is at least 44px high; text entry is 16px. */
async function expectTouchSizes(page) {
  const small = await page.evaluate(() => {
    const visible = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
    const controls = [...document.querySelectorAll('a[href], button, input, select, summary')].filter(visible)
      .filter((el) => !el.closest('nextjs-portal'))
    return controls.filter((el) => el.getBoundingClientRect().height < 43.5
      || (['INPUT', 'SELECT'].includes(el.tagName) && parseFloat(getComputedStyle(el).fontSize) < 16))
      .map((el) => el.outerHTML.slice(0, 120))
  })
  expect(small).toEqual([])
}

/** One yogurt at 45 in the cart, on the payment panel. */
async function oneInPayment(page, fixture) {
  await tile(page, fixture.yogurt).getByRole('button').click()
  await panel(page).getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
  await toPay(page).click()
}

test.afterAll(async () => { await prisma.$disconnect() })

test.describe('FR-300 tablet POS', () => {
  test('sells for cash with the keypad, the cart always beside the products', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await createPosFixture(prisma, { extra: 6 })
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)

    // One compact header and a rail instead of the desktop chrome.
    await expect(rail(page)).toBeVisible()
    await expect(rail(page).getByRole('link', { name: 'ขาย' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: 'เปิดเมนู', exact: true })).toBeVisible()
    await expect(domainBar(page)).toBeHidden()
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeHidden()
    await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'POS' })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('main table')).toHaveCount(0)
    await expect(tile(page, fixture.milk)).toContainText('หมด')
    await expect(tile(page, fixture.milk).getByRole('button')).toBeDisabled()
    await expect(panel(page)).toContainText('ตะกร้าว่าง')
    const columns = () => page.getByRole('list', { name: 'สินค้า' }).evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(await columns()).toBe(3)
    const box = await panel(page).boundingBox()
    expect(box.x + box.width).toBeCloseTo(1024, 0)

    await tile(page, fixture.yogurt).getByRole('button').click()
    await tile(page, fixture.yogurt).getByRole('button').click()
    await tile(page, fixture.cheese).getByRole('button').click()
    await expect(tile(page, fixture.yogurt)).toContainText('ในตะกร้า 2')

    // A missing price blocks payment.
    await panel(page).getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await expect(panel(page).getByLabel('ราคา/หน่วย 2', { exact: true })).toHaveValue('')
    await expect(panel(page)).toContainText('กรอกราคาก่อนรับเงิน')
    await expect(panel(page).getByRole('button', { name: 'กรอกราคาให้ครบ', exact: true })).toBeDisabled()

    // However long the cart, the lines scroll and the button stays on screen.
    for (const product of fixture.more) await tile(page, product).getByRole('button').click()
    const action = panel(page).getByRole('button', { name: 'กรอกราคาให้ครบ', exact: true })
    await expect(action).toBeInViewport({ ratio: 1 })
    const scroller = panel(page).getByTestId('pos-panel-body')
    expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100)
    await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await expect(action).toBeInViewport({ ratio: 1 })
    expect(await page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    for (let number = 8; number > 2; number -= 1) await panel(page).getByRole('button', { name: `ลบรายการ ${number}`, exact: true }).click()
    await panel(page).getByLabel('ราคา/หน่วย 2', { exact: true }).fill('50')
    await panel(page).getByRole('button', { name: 'ส่วนลด / รายละเอียด 2', exact: true }).click()
    await panel(page).getByLabel('ส่วนลด 2', { exact: true }).fill('5')
    await expectTouchSizes(page)
    await expectNoSidewaysScroll(page)
    await shot(page, '1-selling-landscape')

    // Payment replaces the panel; the products stay.
    await toPay(page).click()
    await expect(panel(page)).toContainText('฿135.00')
    await expect(tile(page, fixture.yogurt)).toBeVisible()
    await expect(confirm(page)).toBeDisabled()
    const cash = panel(page).getByLabel('รับเงินสด', { exact: true })
    await expect(cash).toHaveAttribute('inputmode', 'none')
    const pad = panel(page).getByRole('group', { name: 'แป้นตัวเลข' })
    for (const key of ['2', '0', '0', 'ทศนิยม', '5', 'ลบตัวเลข', 'ลบตัวเลข']) await pad.getByRole('button', { name: key, exact: true }).click()
    await expect(cash).toHaveValue('200')
    await expect(panel(page).getByTestId('pos-change')).toHaveText('฿65.00')
    await panel(page).getByRole('button', { name: 'พอดี', exact: true }).click()
    await expect(cash).toHaveValue('135')
    await panel(page).getByRole('button', { name: '฿200', exact: true }).click()
    await panel(page).getByRole('button', { name: 'อ้างอิงธนาคาร / หมายเหตุ / ป้าย terminal' }).click()
    await panel(page).getByLabel('หมายเหตุ (ถ้ามี)', { exact: true }).fill('หน้าร้าน')
    await expect(confirm(page)).toBeInViewport({ ratio: 1 })
    await expectTouchSizes(page)
    await panel(page).getByTestId('pos-panel-body').evaluate((el) => { el.scrollTop = 0 })
    await shot(page, '2-payment-landscape')

    // Two taps before the button repaints make one sale.
    await expect(confirm(page)).toBeEnabled()
    await confirm(page).evaluate((b) => { b.click(); b.click() })
    await expect(panel(page).getByRole('status')).toHaveText('ยืนยันแล้ว')
    await expect(panel(page).getByTestId('pos-change')).toHaveText('฿65.00')
    await expect(panel(page)).toContainText('รับมา ฿200.00 · ยอด ฿135.00')
    await expect(panel(page)).toContainText(/ORD-\d{8}-\d{3}/)
    expect(checkouts).toHaveLength(1)
    expect(checkouts[0]).toMatchObject({ payment: { method: 'CASH', receivedAmount: 200, note: 'หน้าร้าน' } })
    expect(checkouts[0].lines).toMatchObject([{ qty: 2, unitPrice: 45 }, { qty: 1, unitPrice: 50, discount: 5 }])
    await shot(page, '3-result-landscape')

    await panel(page).getByRole('button', { name: 'ขายบิลต่อไป', exact: true }).click()
    await expect(panel(page)).toContainText('ตะกร้าว่าง')
    await expect(tile(page, fixture.yogurt)).toContainText('เหลือ 8')
  })

  test('sells a non-cash sale in portrait, after checking an unanswered one', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await createPosFixture(prisma, { extra: 6 })
    await openPos(page, fixture, PORTRAIT)
    const checkouts = countCheckouts(page)
    let answer = 'refuse'
    await page.route(CHECKOUT_URL, async (route) => {
      if (answer === 'refuse') return route.fulfill({ status: 422, json: { error: 'WAREHOUSE_LOCATION_NOT_FOUND' } })
      if (answer === 'lost') return route.abort()
      return route.continue()
    })

    const columns = await page.getByRole('list', { name: 'สินค้า' }).evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(columns).toBe(2)
    await tile(page, fixture.yogurt).getByRole('button').click()
    await panel(page).getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await expectNoSidewaysScroll(page)
    await shot(page, '4-selling-portrait')
    await toPay(page).click()
    await panel(page).getByRole('button', { name: 'โอน', exact: true }).click()
    await expect(panel(page).getByLabel('รับเงินสด', { exact: true })).toHaveCount(0)
    await expect(panel(page)).toContainText('รอตรวจสอบ')

    // A refusal saved nothing: the cart and the button stay.
    await confirm(page).click()
    await expect(panel(page).getByRole('alert')).toContainText('บันทึกการขายไม่สำเร็จ')
    await expect(confirm(page)).toBeEnabled()

    // No answer at all: the sale may exist, so sending again is a deliberate step.
    answer = 'lost'
    await confirm(page).click()
    await expect(panel(page)).toContainText(UNSURE)
    await expect(confirm(page)).toBeDisabled()
    await expect(panel(page).getByRole('link', { name: 'ดูรายการคำสั่งซื้อ' })).toHaveAttribute('target', '_blank')
    await shot(page, '5-unsure-portrait')
    // Going back to the cart and returning does not lift the block.
    await panel(page).getByRole('button', { name: 'กลับไปตะกร้า', exact: true }).click()
    await expect(panel(page)).toContainText(UNSURE)
    await toPay(page).click()
    await expect(confirm(page)).toBeDisabled()
    await panel(page).getByRole('button', { name: /^ตรวจแล้วไม่มีการขายนี้/ }).click()

    answer = 'ok'
    await confirm(page).click()
    await expect(panel(page).getByRole('status')).toHaveText('รอตรวจสอบ')
    await expect(panel(page).getByTestId('pos-change')).toHaveCount(0)
    expect(checkouts).toHaveLength(3)
    expect(checkouts[2].payment.method).toBe('TRANSFER')
    await shot(page, '6-result-pending-portrait')
  })

  test('adding a product during payment goes back to the cart to price it', async ({ page }) => {
    test.setTimeout(120000)
    const fixture = await createPosFixture(prisma)
    await openPos(page, fixture)
    await oneInPayment(page, fixture)
    await tile(page, fixture.cheese).getByRole('button').click()
    await expect(panel(page).getByLabel('ราคา/หน่วย 2', { exact: true })).toBeVisible()
    await expect(panel(page).getByRole('button', { name: 'กรอกราคาให้ครบ', exact: true })).toBeDisabled()
  })

  // The payment button sits where "รับเงิน" was, and the method outlives a sale:
  // the second tap of a double tap must not record a transfer nobody saw.
  test('does not record a sale from a double tap on รับเงิน', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await createPosFixture(prisma)
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)
    await oneInPayment(page, fixture)
    await panel(page).getByRole('button', { name: 'โอน', exact: true }).click()
    await panel(page).getByRole('button', { name: 'กลับไปตะกร้า', exact: true }).click()
    const box = await toPay(page).boundingBox()
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
    await expect(confirm(page)).toBeEnabled()
    await page.waitForTimeout(500)
    expect(checkouts).toHaveLength(0)
    await confirm(page).click()
    await expect(panel(page).getByRole('status')).toHaveText('รอตรวจสอบ')
    expect(checkouts).toHaveLength(1)
  })

  test('keeps one sale through every width while it is saving and unanswered', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await createPosFixture(prisma)
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)
    let release
    const held = new Promise((resolve) => { release = resolve })
    // The server saves the sale; the answer is held, then lost.
    await page.route(CHECKOUT_URL, async (route) => { await route.fetch(); await held; await route.abort() })
    await oneInPayment(page, fixture)
    await panel(page).getByRole('button', { name: 'พอดี', exact: true }).click()

    // The cart and the payment step survive every width before anything is sent.
    await page.setViewportSize(PHONE)
    await expect(page.getByRole('dialog', { name: 'รับเงิน' }).getByLabel('รับเงินสด', { exact: true })).toHaveValue('45')
    await page.setViewportSize(DESKTOP)
    await expect(page.getByLabel('ราคา/หน่วย 1', { exact: true })).toHaveValue('45')
    await page.setViewportSize(PORTRAIT)
    await expect(panel(page).getByLabel('รับเงินสด', { exact: true })).toHaveValue('45')

    await confirm(page).click()
    const desktopCheckout = page.getByRole('button', { name: /Checkout · บันทึกการขาย|กำลังบันทึก/ })
    const phonePay = page.getByRole('dialog', { name: 'รับเงิน' })
    await expect(confirm(page)).toBeDisabled()
    await expect(tile(page, fixture.cheese).getByRole('button')).toBeDisabled()
    await page.setViewportSize(PHONE)
    await expect(phonePay.getByRole('button', { name: 'กำลังบันทึก…' })).toBeDisabled()
    await page.setViewportSize(DESKTOP)
    await expect(desktopCheckout).toBeDisabled()
    await page.setViewportSize(LANDSCAPE)
    await expect(confirm(page)).toBeDisabled()
    release()

    await expect(panel(page)).toContainText(UNSURE)
    await expect(confirm(page)).toBeDisabled()
    await page.setViewportSize(PHONE)
    await expect(phonePay).toContainText(UNSURE)
    await expect(phonePay.getByRole('button', { name: /^บันทึกการขาย/ })).toBeDisabled()
    await page.setViewportSize(DESKTOP)
    await expect(page.getByText(UNSURE)).toBeVisible()
    await expect(desktopCheckout).toBeDisabled()
    await page.setViewportSize(PORTRAIT)
    await expect(panel(page)).toContainText(UNSURE)
    await expect(confirm(page)).toBeDisabled()
    expect(checkouts).toHaveLength(1)

    await panel(page).getByRole('button', { name: SAVED, exact: true }).click()
    await expect(panel(page)).toContainText('ตะกร้าว่าง')
    await expect(tile(page, fixture.yogurt)).toContainText('เหลือ 9')
    expect(checkouts).toHaveLength(1)
  })

  test('keeps the result through every width and sends nothing again', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await createPosFixture(prisma)
    await openPos(page, fixture)
    const checkouts = countCheckouts(page)
    await oneInPayment(page, fixture)
    await panel(page).getByRole('button', { name: 'พอดี', exact: true }).click()
    await confirm(page).click()
    await expect(panel(page).getByRole('status')).toHaveText('ยืนยันแล้ว')
    await page.setViewportSize(PHONE)
    await expect(page.getByRole('dialog', { name: 'บันทึกการขายแล้ว' })).toBeVisible()
    await page.setViewportSize(DESKTOP)
    await expect(page.getByRole('status').filter({ hasText: 'บันทึกการขายแล้ว' })).toBeVisible()
    await page.setViewportSize(PORTRAIT)
    await expect(panel(page).getByRole('status')).toHaveText('ยืนยันแล้ว')
    await expect(panel(page).getByRole('button', { name: /^บันทึกการขาย/ })).toHaveCount(0)
    expect(checkouts).toHaveLength(1)
  })

  test('keeps every destination and control of the desktop chrome in the drawer', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await createPosFixture(prisma)
    await openPos(page, fixture, DESKTOP)
    const hrefs = (scope) => scope.locator('a[href]').evaluateAll((links) => links.map((a) => a.getAttribute('href')))
    await expect(domainBar(page).getByRole('link', { name: 'ซัพพลายเชน' })).toBeVisible()
    const domains = await hrefs(domainBar(page))
    const sections = await hrefs(page.getByRole('navigation', { name: /sections$/ }))
    expect(domains.length).toBeGreaterThan(1)
    expect(sections.length).toBeGreaterThan(1)

    await page.setViewportSize(LANDSCAPE)
    await tile(page, fixture.yogurt).getByRole('button').click()
    const opener = page.getByRole('button', { name: 'เปิดเมนู', exact: true })
    await opener.click()
    const drawer = page.getByRole('dialog', { name: 'เมนู' })
    await expect(drawer.getByRole('navigation', { name: 'Domains' })).toBeVisible()
    expect(await hrefs(drawer.getByRole('navigation', { name: 'Domains' }))).toEqual(domains)
    expect(await hrefs(drawer.getByRole('navigation', { name: /sections$/ }))).toEqual(sections)
    await expect(drawer.getByRole('button', { name: 'ค้นหาเมนูหรือหน้า' })).toBeVisible()
    await expect(drawer.getByRole('link', { name: 'เลือกธุรกิจจากองค์กร' })).toHaveAttribute('href', '/businesses')
    await expect(drawer).toContainText(fixture.business.name)
    await expect(drawer.getByRole('group', { name: 'Scope view' })).toBeVisible()
    await expect(drawer).toContainText('TH')
    await expect(drawer.getByRole('link', { name: 'My profile' })).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'การแจ้งเตือน', exact: true })).toBeVisible()
    await expectTouchSizes(page)
    await shot(page, '7-drawer-landscape')

    // Closing returns to the sale as it was.
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(opener).toBeFocused()
    await expect(panel(page).getByLabel('ราคา/หน่วย 1', { exact: true })).toBeVisible()
    // Search opens the command palette from the drawer.
    await opener.click()
    await drawer.getByRole('button', { name: 'ค้นหาเมนูหรือหน้า' }).click()
    await expect(drawer).toHaveCount(0)
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    const paletteSearch = palette.getByRole('textbox', { name: 'Command palette search' })
    await expect(paletteSearch).toBeFocused()
    // Escape closes it wherever focus is, not only from the search field.
    await paletteSearch.blur()
    await page.keyboard.press('Escape')
    await expect(palette).toHaveCount(0)

    // The shortcut opens the palette over the sale, never behind the drawer.
    await opener.click()
    await expect(drawer).toBeVisible()
    await page.keyboard.press('Control+k')
    await expect(drawer).toHaveCount(0)
    const search = page.getByRole('dialog').getByRole('textbox').or(page.getByRole('dialog').getByRole('combobox'))
    await expect(search).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(palette).toHaveCount(0)

    // Branch and warehouse are picked from the header.
    await page.getByRole('button', { name: /สาขาหลัก · คลังหลัก/ }).click()
    const context = page.getByRole('dialog', { name: 'สาขาและคลัง' })
    await context.getByLabel('สาขา', { exact: true }).selectOption('')
    await context.getByRole('button', { name: 'เสร็จ', exact: true }).click()
    await expect(page.getByRole('button', { name: /ยังไม่ได้เลือกสาขา · คลังหลัก/ })).toBeVisible()
  })

  test('changes nothing from 1280px or on other pages', async ({ page }) => {
    test.setTimeout(150000)
    const fixture = await createPosFixture(prisma)
    await openPos(page, fixture, DESKTOP)
    await expect(page.getByRole('heading', { name: 'POS checkout', exact: true })).toBeVisible()
    await expect(domainBar(page)).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible()
    await expect(rail(page)).toHaveCount(0)
    await expect(panel(page)).toHaveCount(0)
    await page.setViewportSize({ width: 1279, height: 800 })
    await expect(panel(page)).toBeVisible()
    await expect(domainBar(page)).toBeHidden()
    await page.goto('/commerce/orders')
    await expect(domainBar(page)).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible()
    await expect(rail(page)).toHaveCount(0)
  })
})
