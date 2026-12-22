// @req FR-299 — the phone two-step new order: cards, corrections at the field,
//   Back one layer at a time, "create and receive payment" and "keep as draft",
//   and one order per intent even on a double tap or a failed save.
// @req FR-166, FR-163
// @spec ADR-125 D5, D6, open item 3
// @tested tests/e2e/fr299-mobile-new-order.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { loginAsOwner, readScope } = require('./e2e-auth')

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const CREATE_URL = /\/api\/commerce\/orders$/
const level = (page) => page.evaluate(() => window.history.state?.zuriLayer || 0)

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, ...document.querySelectorAll('[role="dialog"], [role="dialog"] .overflow-y-auto')]
    return Math.max(...boxes.map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

async function openOrders(page) {
  await page.setViewportSize({ width: 375, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: 'Open Business Business 01', exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/commerce/orders')
}

async function createSku(page, name) {
  const scope = await readScope(page.request)
  const businessId = scope.businesses.find((b) => b.code === 'BUS-001').id
  const tag = `${Date.now()}`.slice(-8)
  const post = async (url, data) => {
    const response = await page.request.post(url, { data: { businessId, ...data } })
    expect(response.ok(), `${url} ${response.status()}`).toBe(true)
    return response.json()
  }
  const category = await post('/api/inventory/categories', { code: `n-cat-${tag}`, nameTh: 'หมวดออเดอร์', nameEn: 'Order' })
  const master = await post('/api/inventory/product-masters', { code: `N-PM-${tag}`, categoryId: category.id, nameTh: name, nameEn: 'Order master', nature: 'GOOD' })
  return post('/api/inventory/products', { code: `N-${tag}`, productMasterId: master.id, name, stockPolicy: 'TRACKED', trackingMode: 'LOT' })
}

/** Counts the create requests the page really sends. */
function countCreates(page) {
  const seen = []
  page.on('request', (r) => { if (r.method() === 'POST' && CREATE_URL.test(r.url())) seen.push(r.postDataJSON()) })
  return seen
}

// The floating action, or the empty list's own button on a fresh database.
const fab = (page) => page.getByRole('button', { name: /^(ออเดอร์ใหม่|สร้างออเดอร์)$/ })
const composer = (page) => page.getByRole('dialog', { name: 'ออเดอร์ใหม่' })

async function addFreeLine(compose, description, price) {
  await compose.getByRole('button', { name: 'รายการระบุเอง', exact: true }).click()
  await compose.getByLabel('รายการ 1', { exact: true }).fill(description)
  await compose.getByLabel('ราคา 1', { exact: true }).fill(price)
  await compose.getByRole('button', { name: 'ถัดไป', exact: true }).click()
}

test.describe('FR-299 mobile new order', () => {
  test('builds an order in two steps, Back one layer at a time, then receives payment', async ({ page }) => {
    test.setTimeout(120000)
    await openOrders(page)
    const sku = await createSku(page, 'คุกกี้เนย กล่องเล็ก')
    await page.reload()
    const creates = countCreates(page)

    await fab(page).click()
    const compose = composer(page)
    await expect(compose).toContainText('ขั้น 1 จาก 2')
    await expect(compose.getByTestId('new-order-line')).toHaveCount(0)
    await expect(compose.getByRole('button', { name: /สแกน/ })).toHaveCount(0)

    await compose.getByRole('button', { name: 'เพิ่มสินค้า', exact: true }).click()
    const picker = page.getByRole('dialog', { name: 'เพิ่มสินค้า' })
    await expect.poll(() => level(page)).toBe(2)
    await page.goBack()
    await expect(picker).toHaveCount(0)
    await expect(compose).toBeVisible()
    await compose.getByRole('button', { name: 'ค้นหาสินค้า (SKU)', exact: true }).click()
    await picker.getByLabel('ค้นหาสินค้า (SKU)', { exact: true }).fill(sku.code)
    await picker.getByRole('button', { name: sku.code }).click()
    await expect(picker).toHaveCount(0)

    // The price is never filled in for the user, and the card says so.
    const price = compose.getByLabel('ราคา 1', { exact: true })
    await expect(price).toHaveValue('')
    await expect(compose).toContainText('ใส่ราคาต่อหน่วยของรายการนี้ก่อน')
    await expect(price).toHaveCSS('font-size', '16px')
    await compose.getByRole('button', { name: 'ถัดไป', exact: true }).click()
    await expect(compose).toContainText('ขั้น 1 จาก 2')
    await expect(price).toBeFocused()
    await compose.getByRole('button', { name: 'เพิ่มจำนวน 1', exact: true }).click()
    await compose.getByRole('button', { name: 'เพิ่มจำนวน 1', exact: true }).click()
    await price.fill('85')
    await compose.getByRole('button', { name: 'รายการระบุเอง', exact: true }).click()
    await compose.getByLabel('รายการ 2', { exact: true }).fill('ขนมปังเนยสด')
    await compose.getByLabel('ราคา 2', { exact: true }).fill('50')
    await expect(compose).toContainText('2 รายการ')
    await expect(compose.getByTestId('new-order-total')).toHaveText('฿305.00')
    await expectNoSidewaysScroll(page)
    await shot(page, 'new-order-step1')

    await compose.getByRole('button', { name: 'ถัดไป', exact: true }).click()
    await expect(compose).toContainText('ขั้น 2 จาก 2')
    await expect(compose.getByRole('button', { name: 'ออนไลน์', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await compose.getByRole('button', { name: 'ออนไลน์', exact: true }).click()
    await expect(compose.getByLabel('หมายเหตุ', { exact: true })).toHaveCount(0)
    await compose.getByRole('button', { name: /^หมายเหตุ/ }).click()
    await compose.getByLabel('หมายเหตุ', { exact: true }).fill('ฝากหน้าร้าน')
    await compose.getByRole('button', { name: /^ส่วนลดทั้งออเดอร์/ }).click()
    await compose.getByLabel('ส่วนลดทั้งออเดอร์', { exact: true }).fill('5')
    await expect(compose.getByTestId('new-order-total')).toHaveText('฿300.00')
    await expectNoSidewaysScroll(page)
    await shot(page, 'new-order-step2')

    // Back: step 2, then step 1, then closed; what was typed stays.
    await expect.poll(() => level(page)).toBe(2)
    await page.goBack()
    await expect(compose).toContainText('ขั้น 1 จาก 2')
    await expect(compose.getByLabel('ราคา 2', { exact: true })).toHaveValue('50')
    await page.goBack()
    await expect(compose).toHaveCount(0)
    await expect(page).toHaveURL(/\/commerce\/orders$/)
    expect(await level(page)).toBe(0)
    await fab(page).click()
    await compose.getByRole('button', { name: 'ถัดไป', exact: true }).click()
    await compose.getByRole('button', { name: 'ย้อนกลับ', exact: true }).click()
    await compose.getByRole('button', { name: 'ถัดไป', exact: true }).click()
    await expect(compose.getByTestId('new-order-total')).toHaveText('฿300.00')

    const created = page.waitForResponse((r) => r.request().method() === 'POST' && CREATE_URL.test(r.url()))
    // Two taps before the buttons can repaint.
    await compose.getByRole('button', { name: 'สร้างออเดอร์และรับชำระ', exact: true }).evaluate((b) => { b.click(); b.click() })
    const order = await (await created).json()
    const sheet = page.getByRole('dialog', { name: 'รับชำระ' })
    await expect(sheet).toBeVisible()
    await expect(compose).toHaveCount(0)
    await expect(sheet.getByLabel('จำนวนเงิน', { exact: true })).toHaveValue('300')
    await expect(sheet.getByRole('status')).toContainText(order.code)
    expect(creates).toHaveLength(1)
    expect(creates[0]).toMatchObject({ origin: 'ONLINE', discount: 5, notes: 'ฝากหน้าร้าน' })
    await expectNoSidewaysScroll(page)

    // Closing the payment step keeps the order, unconfirmed; one Back per layer.
    await expect.poll(() => level(page)).toBe(2)
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    const detail = page.getByRole('dialog', { name: order.code })
    await expect(detail).toContainText('ร่าง')
    await page.goBack()
    await expect(detail).toHaveCount(0)
    await expect(page.getByTestId('order-card').filter({ hasText: order.code })).toContainText('ร่าง')
    expect(creates).toHaveLength(1)

    // The form is empty again.
    await fab(page).click()
    await expect(compose.getByTestId('new-order-line')).toHaveCount(0)
  })

  test('keeps the draft button to a draft, and a failed save keeps what was typed', async ({ page }) => {
    test.setTimeout(120000)
    await openOrders(page)
    const creates = countCreates(page)
    let answer = 'refuse'
    await page.route(CREATE_URL, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      if (answer === 'refuse') return route.fulfill({ status: 422, json: { error: 'PRODUCT_NOT_FOUND' } })
      if (answer === 'lost') return route.abort()
      return route.continue()
    })

    await fab(page).click()
    const compose = composer(page)
    await addFreeLine(compose, 'ของที่ต้องไม่หาย', '120')
    const draft = compose.getByRole('button', { name: 'สร้างเป็นร่างไว้ก่อน', exact: true })
    await draft.click()
    await expect(compose.getByRole('alert')).toContainText('สร้างออเดอร์ไม่สำเร็จ')
    await expect(compose).toContainText('ของที่ต้องไม่หาย')
    await expect(draft).toBeEnabled()

    // No answer at all: the order may exist, so sending again is a deliberate step.
    answer = 'lost'
    await draft.click()
    await expect(compose).toContainText('ยังไม่ทราบว่าออเดอร์ถูกบันทึกแล้วหรือไม่')
    await expect(draft).toBeDisabled()
    await expect(compose.getByRole('button', { name: 'สร้างออเดอร์และรับชำระ', exact: true })).toBeDisabled()
    await compose.getByRole('button', { name: /^ตรวจแล้วไม่มีออเดอร์นี้/ }).click()
    answer = 'ok'
    await draft.click()
    await expect(compose).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText('ยอดรวม 120.00 บาท')
    expect(creates).toHaveLength(3)
    await expect.poll(() => level(page)).toBe(0)
  })
})
