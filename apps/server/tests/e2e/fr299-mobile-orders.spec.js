// @req FR-299 — Commerce orders below 768px: cards, the full-screen order, the
//   payment sheet, verification, empty and error states; desktop keeps its table.
// @req FR-166, FR-163, FR-196
// @spec ADR-125 D4, D5, D6
// @tested tests/e2e/fr299-mobile-orders.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { loginAsOwner, readScope } = require('./e2e-auth')

// Screenshots stay in Playwright's output unless a reviewer asks for them elsewhere.
const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const ORDERS_URL = /\/api\/commerce\/orders\?/

/** Neither the page nor any open overlay may scroll sideways. */
async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.querySelector('main'), ...document.querySelectorAll('[role="dialog"], [role="dialog"] .overflow-y-auto')]
    return Math.max(...boxes.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

async function openOrders(page, width = 375) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: 'Open Business Business 01', exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/commerce/orders')
}

async function createOrder(page, description, unitPrice) {
  const scope = await readScope(page.request)
  const businessId = scope.businesses.find((b) => b.code === 'BUS-001').id
  const response = await page.request.post('/api/commerce/orders', { data: { businessId, origin: 'WALK_IN', lines: [{ description, qty: 1, unitPrice }] } })
  expect(response.ok()).toBe(true)
  return response.json()
}

test.describe('FR-299 mobile orders', () => {
  test('lists cards, records and verifies a payment, and closes the order without a new URL', async ({ page }) => {
    test.setTimeout(120000)
    await openOrders(page)
    await createOrder(page, 'ขนมปังเนยสด', 50)

    // The two-step new order, full screen behind the single floating action.
    const fab = page.getByRole('button', { name: 'ออเดอร์ใหม่', exact: true })
    await expect(fab).toBeVisible()
    await expect(page.getByLabel('รายการ 1', { exact: true })).toHaveCount(0)
    await fab.click()
    const compose = page.getByRole('dialog', { name: 'ออเดอร์ใหม่' })
    await compose.getByRole('button', { name: 'รายการระบุเอง', exact: true }).click()
    await compose.getByLabel('รายการ 1', { exact: true }).fill('คุกกี้เนย กล่องเล็ก')
    await compose.getByLabel('ราคา 1', { exact: true }).fill('305')
    await expect(compose.getByLabel('ราคา 1', { exact: true })).toHaveCSS('font-size', '16px')
    await expectNoSidewaysScroll(page)
    await compose.getByRole('button', { name: 'ถัดไป', exact: true }).click()
    await compose.getByRole('button', { name: 'สร้างเป็นร่างไว้ก่อน', exact: true }).click()
    await expect(compose).toHaveCount(0)
    const status = page.getByRole('status')
    await expect(status).toContainText('ยอดรวม 305.00 บาท')
    const code = (await status.textContent()).match(/ORD-\d{8}-\d{3}/)[0]

    await expect(page.locator('main table')).toHaveCount(0)
    const card = page.getByTestId('order-card').filter({ hasText: code })
    await expect(card).toContainText('ยังไม่ชำระ')
    // The first card is on the first screen, under the tabs, and nothing floats over them.
    const first = await page.getByTestId('order-card').first().boundingBox()
    expect(first.y + first.height).toBeLessThan(812 - 64)
    await expect(page.getByRole('navigation', { name: 'จัดการคำสั่งซื้อ sections' })).toHaveCount(0)
    await page.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click()
    await expect(page.getByRole('link', { name: 'สูตรคำนวณราคา', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click()
    expect((await fab.boundingBox()).y + 52).toBeLessThanOrEqual(812 - 64)
    await expectNoSidewaysScroll(page)
    await shot(page, 'list')

    await card.getByRole('button', { name: 'ยืนยัน', exact: true }).click()
    await expect(card).toContainText('ยืนยันแล้ว')

    // Receive payment: a sheet with a filled amount.
    await card.getByRole('button', { name: 'รับชำระ', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'รับชำระ' })
    const amount = sheet.getByLabel('จำนวนเงิน', { exact: true })
    await expect(amount).toHaveValue('305')
    await expect(amount).toHaveCSS('font-size', '16px')
    expect((await amount.boundingBox()).height).toBe(48)
    await sheet.getByLabel('อ้างอิงธนาคาร', { exact: true }).fill(`M-REF-${Date.now()}`)
    await expectNoSidewaysScroll(page)
    await shot(page, 'payment')
    const recorded = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/payments'))
    await sheet.getByRole('button', { name: 'บันทึกการชำระ ฿305.00', exact: true }).click()
    expect((await recorded).ok()).toBe(true)
    await expect(sheet).toHaveCount(0)

    // Full-screen order, same URL.
    const detail = page.getByRole('dialog', { name: code })
    await expect(detail).toBeVisible()
    await expect(page).toHaveURL(/\/commerce\/orders$/)
    const pending = detail.getByTestId('payment-card')
    await expect(pending).toContainText('รอตรวจ')
    await expectNoSidewaysScroll(page)
    await shot(page, 'verify')
    await detail.getByRole('button', { name: /^รายการสินค้า/ }).click()
    await expect(detail.getByText('คุกกี้เนย กล่องเล็ก')).toBeVisible()
    await shot(page, 'detail')

    // FR-196: refused without the tick, accepted with it.
    await pending.getByRole('button', { name: 'ตรวจแล้ว', exact: true }).click()
    await expect(detail.getByRole('alert')).toContainText('ให้ผู้ใช้อื่นตรวจสอบ')
    await shot(page, 'error-save')
    await pending.getByRole('checkbox').check()
    await pending.getByRole('button', { name: 'ตรวจแล้ว', exact: true }).click()
    await expect(detail.getByRole('status')).toContainText('ชำระครบ')
    await expect(detail.getByRole('alert')).toHaveCount(0)

    await detail.getByRole('button', { name: 'ปิดออเดอร์', exact: true }).click()
    const close = page.getByRole('dialog', { name: 'ปิดออเดอร์' })
    await expect(close.getByRole('checkbox')).not.toBeChecked()
    await close.getByRole('button', { name: 'ยืนยันปิดออเดอร์' }).click()
    await expect(detail).toHaveCount(0)
    await expect(card).toHaveCount(0)
    await page.getByRole('button', { name: 'รวมออเดอร์ที่ปิดแล้ว' }).click()
    await expect(card).toContainText('เสร็จสิ้น')
    await card.getByRole('button', { name: `เปิดออเดอร์ ${code}` }).click()
    await detail.getByRole('button', { name: 'ย้อนกลับ' }).click()
    await expect(detail).toHaveCount(0)
  })

  test('closes one overlay per Back press and leaves no stale history entry', async ({ page }) => {
    test.setTimeout(120000)
    await openOrders(page)
    await page.goto('/commerce')
    await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'คำสั่งซื้อ', exact: true }).click()
    await expect(page).toHaveURL(/\/commerce\/orders$/)
    const order = await createOrder(page, 'ปุ่มย้อนกลับ', 40)
    await page.getByRole('button', { name: 'โหลดใหม่' }).click()
    const level = () => page.evaluate(() => window.history.state?.zuriLayer || 0)
    const card = page.getByTestId('order-card').filter({ hasText: order.code })
    const detail = page.getByRole('dialog', { name: order.code })
    const sheet = page.getByRole('dialog', { name: 'รับชำระ' })
    const compose = page.getByRole('dialog', { name: 'ออเดอร์ใหม่' })

    // New-order form: Back closes it, and what was typed is still there.
    await page.getByRole('button', { name: 'ออเดอร์ใหม่', exact: true }).click()
    await compose.getByRole('button', { name: 'รายการระบุเอง', exact: true }).click()
    await compose.getByLabel('รายการ 1', { exact: true }).fill('ค้างไว้')
    await expect.poll(level).toBe(1)
    await page.goBack()
    await expect(compose).toHaveCount(0)
    await expect(page).toHaveURL(/\/commerce\/orders$/)
    await page.getByRole('button', { name: 'ออเดอร์ใหม่', exact: true }).click()
    await expect(compose.getByLabel('รายการ 1', { exact: true })).toHaveValue('ค้างไว้')
    await compose.getByRole('button', { name: 'ปิด', exact: true }).click()
    await expect.poll(level).toBe(0)

    // Sheet over order detail: one layer per Back.
    await card.getByRole('button', { name: `เปิดออเดอร์ ${order.code}` }).click()
    await detail.getByRole('button', { name: 'รับชำระ', exact: true }).click()
    await sheet.getByLabel('อ้างอิงธนาคาร', { exact: true }).fill('BACK-REF')
    await expect.poll(level).toBe(2)
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(detail).toBeVisible()
    await detail.getByRole('button', { name: 'รับชำระ', exact: true }).click()
    await expect(sheet.getByLabel('อ้างอิงธนาคาร', { exact: true })).toHaveValue('BACK-REF')
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await page.goBack()
    await expect(detail).toHaveCount(0)
    await expect(card).toBeVisible()
    await expect(page).toHaveURL(/\/commerce\/orders$/)
    expect(await level()).toBe(0)

    // A card button that opens both layers at once, then closed on screen.
    await card.getByRole('button', { name: 'ยืนยัน', exact: true }).click()
    await expect(card).toContainText('ยืนยันแล้ว')
    await card.getByRole('button', { name: 'รับชำระ', exact: true }).click()
    await expect.poll(level).toBe(2)
    await sheet.getByRole('button', { name: 'ปิด', exact: true }).click()
    await expect.poll(level).toBe(1)
    await detail.getByRole('button', { name: 'ย้อนกลับ' }).click()
    await expect.poll(level).toBe(0)

    // Nothing stale is left: one Back now leaves for the page before this one,
    // and the App Router still navigates both ways.
    await page.goBack()
    await expect(page).toHaveURL(/\/commerce$/)
    await page.goForward()
    await expect(page).toHaveURL(/\/commerce\/orders$/)
    await expect(card).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // A reload with an overlay open lands on a clean list with no leftover entry.
    await card.getByRole('button', { name: `เปิดออเดอร์ ${order.code}` }).click()
    await expect.poll(level).toBe(1)
    await page.reload()
    await expect(card).toBeVisible()
    await expect.poll(level).toBe(0)
    await expect(detail).toHaveCount(0)
  })

  test('shows the empty, load-failure and no-permission states', async ({ page }) => {
    let answer = { status: 200, json: { orders: [], summary: { open: 0, unpaid: 0, pendingPayments: 0 } } }
    await page.route(ORDERS_URL, (route) => route.fulfill(answer))
    await openOrders(page)

    await expect(page.getByText('ยังไม่มีออเดอร์ที่เปิดอยู่')).toBeVisible()
    await expect(page.getByRole('group', { name: 'ตัวกรอง' })).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    await shot(page, 'empty')

    answer = { status: 500, json: { error: 'INTERNAL' } }
    await page.reload()
    await expect(page.getByText('โหลดออเดอร์ไม่สำเร็จ')).toBeVisible()
    await shot(page, 'error-load')
    answer = { status: 200, json: { orders: [], summary: { open: 0, unpaid: 0, pendingPayments: 0 } } }
    await page.getByRole('button', { name: 'ลองใหม่' }).click()
    await expect(page.getByText('ยังไม่มีออเดอร์ที่เปิดอยู่')).toBeVisible()

    answer = { status: 404, json: { error: 'NOT_FOUND' } }
    await page.reload()
    await expect(page.getByText('คุณยังไม่มีสิทธิ์ดูคำสั่งซื้อของธุรกิจนี้')).toBeVisible()
    await expect(page.getByRole('link', { name: 'กลับหน้าหลัก' })).toHaveAttribute('href', '/overview')
    await shot(page, 'error-permission')
  })

  test('keeps the desktop table and inline form at 768px and above', async ({ page }) => {
    await openOrders(page, 1280)
    await createOrder(page, 'รายการเดสก์ท็อป', 10)
    await page.reload()
    await expect(page.locator('main table').first()).toBeVisible()
    await expect(page.getByLabel('รายการ 1', { exact: true })).toBeVisible()
    await expect(page.getByTestId('order-card')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'ออเดอร์ใหม่', exact: true })).toHaveCount(0)
    await page.setViewportSize({ width: 768, height: 900 })
    await expect(page.locator('main table').first()).toBeVisible()
    await page.setViewportSize({ width: 767, height: 900 })
    await expect(page.getByTestId('order-card').first()).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(0)
  })
})
