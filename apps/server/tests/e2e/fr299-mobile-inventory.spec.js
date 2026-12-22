// @req FR-299 — the Inventory dashboard below 768px: product cards, the goods
//   receipt form, issue through the menu, Back, empty and error states; desktop
//   keeps its table and forms.
// @req FR-154, FR-155, FR-204
// @spec ADR-125 D4, D5, D6
// @tested tests/e2e/fr299-mobile-inventory.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { loginAsOwner, readScope } = require('./e2e-auth')

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const STOCK_URL = /\/api\/inventory\/stock\?/

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.querySelector('main'), ...document.querySelectorAll('[role="dialog"], [role="dialog"] .overflow-y-auto')]
    return Math.max(...boxes.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

async function openInventory(page, width = 375) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: 'Open Business Business 01', exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/inventory')
}

/** A LOT-tracked SKU with a BOX12 pack, made through the existing routes. */
async function createLotSku(page, label) {
  const scope = await readScope(page.request)
  const businessId = scope.businesses.find((b) => b.code === 'BUS-001').id
  const tag = `${Date.now()}`.slice(-8)
  const post = async (url, data) => {
    const response = await page.request.post(url, { data: { businessId, ...data } })
    expect(response.ok(), `${url} ${response.status()}`).toBe(true)
    return response.json()
  }
  const category = await post('/api/inventory/categories', { code: `m-cat-${tag}`, nameTh: 'หมวดมือถือ', nameEn: 'Phone' })
  const master = await post('/api/inventory/product-masters', { code: `M-PM-${tag}`, categoryId: category.id, nameTh: label, nameEn: 'Phone master', nature: 'GOOD' })
  // "000" sorts the SKU to the top of the list, so it is on the first screen.
  const sku = await post('/api/inventory/products', { code: `000-M-${tag}`, productMasterId: master.id, name: label, stockPolicy: 'TRACKED', trackingMode: 'LOT', safetyStock: 10 })
  await post(`/api/inventory/products/${sku.id}/unit-conversions`, { unit: 'BOX12', factor: 12, usage: 'ANY' })
  return { ...sku, businessId }
}

const level = (page) => page.evaluate(() => window.history.state?.zuriLayer || 0)

test.describe('FR-299 mobile inventory', () => {
  test('lists cards, receives goods with validation, and issues through the menu', async ({ page }) => {
    test.setTimeout(120000)
    await openInventory(page)
    const sku = await createLotSku(page, 'นมสดพาสเจอร์ไรซ์ 1 ลิตร')
    await page.getByRole('button', { name: 'โหลดใหม่' }).click()

    const card = page.getByTestId('product-card').filter({ hasText: sku.code })
    await expect(card).toContainText('ต่ำกว่าขั้นต่ำ (10)')
    await expect(page.locator('main table')).toHaveCount(0)
    const box = await card.boundingBox()
    expect(box.y + box.height).toBeLessThan(812 - 64)
    const fab = page.getByRole('button', { name: 'รับเข้า', exact: true })
    expect((await fab.boundingBox()).y + 52).toBeLessThanOrEqual(812 - 64)
    // One tab row: no floating chips above it.
    await expect(page.getByRole('navigation', { name: 'สินค้าคงคลัง sections' })).toHaveCount(0)
    await page.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click()
    await expect(page.getByRole('link', { name: 'ใบสั่งงาน', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click()
    const search = page.getByLabel('ค้นหาสินค้า', { exact: true })
    await search.fill(sku.code)
    await expect(page.getByTestId('product-card')).toHaveCount(1)
    await search.fill('')
    await page.getByRole('button', { name: /^ต่ำกว่าขั้นต่ำ \d+/ }).click()
    await expect(card).toBeVisible()
    await expectNoSidewaysScroll(page)
    await shot(page, 'list')

    await fab.click()
    const receipt = page.getByRole('dialog', { name: 'รับสินค้าเข้า' })
    await expect(receipt.getByRole('button', { name: /^บันทึก/ })).toHaveCount(0)
    await receipt.getByLabel('เลือกสินค้า', { exact: true }).first().fill(sku.code)
    await shot(page, 'receipt-pick')
    await receipt.getByRole('button', { name: new RegExp(sku.code) }).click()

    // Pressing save with nothing typed explains each field under it.
    await receipt.getByRole('button', { name: 'บันทึกรับเข้า', exact: true }).click()
    await expect(receipt.getByText('ใส่จำนวนก่อน')).toBeVisible()
    await expect(receipt.getByText('ใส่เลข Lot ตามฉลากของสินค้า')).toBeVisible()
    await expectNoSidewaysScroll(page)
    await shot(page, 'receipt-validation')

    const quantity = receipt.getByLabel('จำนวนที่รับ', { exact: true })
    await expect(quantity).toHaveCSS('font-size', '16px')
    expect((await quantity.boundingBox()).height).toBe(48)
    await quantity.fill('2')
    await receipt.getByRole('button', { name: /\(12\)$/ }).click()
    const lot = receipt.getByLabel('Lot', { exact: true })
    await expect(lot).toHaveCSS('font-size', '16px')
    const lotCode = `LOT-${Date.now()}`
    await lot.fill(lotCode)
    const expiry = receipt.getByLabel('วันหมดอายุ (ถ้ามี)', { exact: true })
    await expect(expiry).toHaveCSS('font-size', '16px')
    expect((await expiry.boundingBox()).height).toBe(48)
    await expiry.fill('2028-01-05')
    await receipt.getByRole('button', { name: /^อ้างอิง/ }).click()
    await receipt.getByLabel('อ้างอิง (PO / ใบส่งของ)', { exact: true }).fill('PO-PHONE')
    await expect(receipt.getByTestId('movement-preview')).toContainText('คงเหลือ 0 → 24')
    await expectNoSidewaysScroll(page)
    await shot(page, 'receipt')
    const recorded = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/inventory/stock-movements'))
    await receipt.getByRole('button', { name: /^บันทึกรับเข้า 24/ }).click()
    expect((await recorded).ok()).toBe(true)
    const stored = await (await page.request.get(`/api/inventory/lots?businessId=${sku.businessId}&productId=${sku.id}`)).json()
    expect(stored.find((row) => row.code === lotCode).expiresAt).toBe('2028-01-05T00:00:00.000Z')
    await expect(receipt).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText('คงเหลือ 0 → 24')
    // The chip still narrows the list, so the refilled SKU has left it.
    await expect(card).toHaveCount(0)
    await page.getByRole('button', { name: /^ทั้งหมด \d+/ }).click()
    await expect(card).toContainText('24')
    await expect(card).not.toContainText('ต่ำกว่าขั้นต่ำ')
    await shot(page, 'receipt-success')

    // The same lot with another date is refused and nothing is received.
    await fab.click()
    await receipt.getByRole('button', { name: new RegExp(sku.code) }).click()
    await receipt.getByLabel('จำนวนที่รับ', { exact: true }).fill('1')
    await receipt.getByLabel('Lot', { exact: true }).fill(lotCode)
    await receipt.getByLabel('วันหมดอายุ (ถ้ามี)', { exact: true }).fill('2028-02-01')
    await receipt.getByRole('button', { name: /^บันทึกรับเข้า 1/ }).click()
    await expect(receipt.getByRole('alert')).toContainText('มีวันหมดอายุเป็นวันอื่นอยู่แล้ว')
    await expect(receipt.getByLabel('วันหมดอายุ (ถ้ามี)', { exact: true })).toHaveValue('2028-02-01')
    await expect(receipt.getByTestId('movement-preview')).toContainText('คงเหลือ 24 → 25')
    await shot(page, 'error-expiry')
    await receipt.getByRole('button', { name: 'ปิด', exact: true }).click()

    // Issue keeps the same layout; a refusal keeps what was typed.
    await page.getByRole('button', { name: 'จ่ายออก ปรับยอด หรือสร้างรายการ' }).click()
    const menu = page.getByRole('dialog', { name: 'จัดการสต๊อก' })
    await shot(page, 'menu')
    await menu.getByRole('button', { name: 'จ่ายสินค้าออก' }).click()
    const issue = page.getByRole('dialog', { name: 'จ่ายสินค้าออก' })
    await issue.getByRole('button', { name: new RegExp(sku.code) }).click()
    await issue.getByLabel('จำนวนที่จ่าย', { exact: true }).fill('100')
    await issue.getByRole('button', { name: /^บันทึกจ่ายออก/ }).click()
    await expect(issue.getByRole('alert')).toContainText('สต๊อกไม่พอ')
    await expect(issue.getByLabel('จำนวนที่จ่าย', { exact: true })).toHaveValue('100')
    await shot(page, 'error-save')
    await issue.getByRole('button', { name: 'ปิด', exact: true }).click()

    // The catalogue forms stay reachable behind the menu.
    await page.getByRole('button', { name: 'จ่ายออก ปรับยอด หรือสร้างรายการ' }).click()
    await menu.getByRole('button', { name: 'สร้างหมวดหมู่ สินค้าหลัก หรือ SKU' }).click()
    const create = page.getByRole('dialog', { name: 'สร้างรายการสินค้า' })
    const code = `phone-${Date.now()}`
    await create.getByLabel('รหัส', { exact: true }).first().fill(code)
    await create.getByLabel('ชื่อ (ไทย)', { exact: true }).first().fill('หมวดจากมือถือ')
    await create.getByLabel('ชื่อ (อังกฤษ)', { exact: true }).first().fill('From phone')
    await create.getByRole('button', { name: 'สร้างหมวดหมู่', exact: true }).click()
    await expect(create.getByRole('status')).toContainText(`สร้างหมวดหมู่ ${code} แล้ว`)
    await expectNoSidewaysScroll(page)
    await shot(page, 'create')
  })

  test('closes one overlay per Back press', async ({ page }) => {
    test.setTimeout(120000)
    await openInventory(page)
    const sku = await createLotSku(page, 'สินค้าปุ่มย้อนกลับ')
    await page.getByRole('button', { name: 'โหลดใหม่' }).click()
    const receipt = page.getByRole('dialog', { name: 'รับสินค้าเข้า' })
    const menu = page.getByRole('dialog', { name: 'จัดการสต๊อก' })

    await page.getByRole('button', { name: 'รับเข้า', exact: true }).click()
    await receipt.getByRole('button', { name: new RegExp(sku.code) }).click()
    await receipt.getByLabel('จำนวนที่รับ', { exact: true }).fill('7')
    await receipt.getByRole('button', { name: 'เปลี่ยน', exact: true }).click()
    await expect.poll(() => level(page)).toBe(2)
    await page.goBack()
    await expect(receipt.getByLabel('จำนวนที่รับ', { exact: true })).toHaveValue('7')
    await page.goBack()
    await expect(receipt).toHaveCount(0)
    await expect(page).toHaveURL(/\/inventory$/)
    await page.getByRole('button', { name: 'รับเข้า', exact: true }).click()
    await expect(receipt.getByLabel('จำนวนที่รับ', { exact: true })).toHaveValue('7')
    await receipt.getByRole('button', { name: 'ปิด', exact: true }).click()
    await expect.poll(() => level(page)).toBe(0)

    await page.getByRole('button', { name: 'จ่ายออก ปรับยอด หรือสร้างรายการ' }).click()
    await expect.poll(() => level(page)).toBe(1)
    await page.goBack()
    await expect(menu).toHaveCount(0)
    await expect(page).toHaveURL(/\/inventory$/)
    expect(await level(page)).toBe(0)
  })

  test('shows the empty, load-failure and no-permission states', async ({ page }) => {
    const empty = { status: 200, json: { products: [], counts: { products: 0, belowSafetyStock: 0 } } }
    let answer = empty
    await page.route(STOCK_URL, (route) => route.fulfill(answer))
    await openInventory(page)

    await expect(page.getByText('ยังไม่มีสินค้า', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'รับเข้า', exact: true })).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    await shot(page, 'empty')

    answer = { status: 500, json: { error: 'INTERNAL' } }
    await page.reload()
    await expect(page.getByText('โหลดสินค้าไม่สำเร็จ')).toBeVisible()
    await shot(page, 'error-load')
    answer = empty
    await page.getByRole('button', { name: 'ลองใหม่' }).click()
    await expect(page.getByText('ยังไม่มีสินค้า', { exact: true })).toBeVisible()

    answer = { status: 404, json: { error: 'Business not found' } }
    await page.reload()
    await expect(page.getByText('คุณยังไม่มีสิทธิ์ดูสินค้าคงคลังของธุรกิจนี้')).toBeVisible()
    await expect(page.getByRole('link', { name: 'กลับหน้าหลัก' })).toHaveAttribute('href', '/overview')
    await shot(page, 'error-permission')
  })

  test('keeps the desktop table and forms at 768px and above', async ({ page }) => {
    await openInventory(page, 1280)
    await createLotSku(page, 'รายการเดสก์ท็อป')
    await page.reload()
    await expect(page.locator('main table').first()).toBeVisible()
    await expect(page.getByLabel('รหัส SKU', { exact: true })).toBeVisible()
    await expect(page.getByTestId('product-card')).toHaveCount(0)
    await page.setViewportSize({ width: 768, height: 900 })
    await expect(page.locator('main table').first()).toBeVisible()
    await page.setViewportSize({ width: 767, height: 900 })
    await expect(page.getByTestId('product-card').first()).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(0)
  })
})
