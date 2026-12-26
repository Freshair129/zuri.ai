const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

// @req FR-307 — a place's contents, a move out of it and the count preselect,
// on a phone and on a desktop, over the real located ledger.
// @spec ADR-129; BR-026
// @tested tests/e2e/fr307-warehouse-console.spec.js
const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
test.afterAll(async () => prisma.$disconnect())

async function seed() {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const business = await prisma.business.create({ data: { code: `WH-${tag}`, name: `Warehouse fixture ${tag}`, tenantId: tenant.id } })
  await prisma.membership.create({ data: { personId: owner.id, tenantId: tenant.id, businessId: business.id, role: 'OWNER', status: 'ACTIVE', domainKeysJson: '["inventory","warehouse"]' } })
  const scope = { tenantId: tenant.id, businessId: business.id }
  const category = await prisma.inventoryCategory.create({ data: { ...scope, code: `CAT-WH-${tag}`, nameTh: 'คลัง', nameEn: 'Warehouse' } })
  const master = await prisma.productMaster.create({ data: { ...scope, code: `PM-WH-${tag}`, nameTh: 'แก้ว', nameEn: 'Tumbler', categoryId: category.id } })
  const product = await prisma.product.create({ data: { ...scope, code: `TUM-${tag}`, name: 'แก้วทดสอบ', productMasterId: master.id, stockPolicy: 'TRACKED', trackingMode: 'NONE' } })
  const from = await prisma.warehouseLocation.create({ data: { ...scope, code: `A-${tag}`, name: 'คลังต้นทาง', type: 'TH_FINISHED_GOODS' } })
  const to = await prisma.warehouseLocation.create({ data: { ...scope, code: `B-${tag}`, name: 'คลังปลายทาง', type: 'TH_CENTRAL_RAW' } })
  await prisma.stockMovement.createMany({ data: [
    { ...scope, productId: product.id, kind: 'RECEIPT', quantity: 10, targetLocationId: from.id },
    { ...scope, productId: product.id, kind: 'RECEIPT', quantity: 3 },
  ] })
  return { business, product, from, to }
}

async function enter(page, business) {
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${business.name}`, exact: true }).filter({ hasText: business.code }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/warehouse')
  await expect(page.getByRole('heading', { name: 'คลังสินค้า', exact: true })).toBeVisible()
}

for (const [name, width, height] of [['phone', 375, 812], ['desktop', 1280, 800]]) {
  test(`shows what a location holds, moves it and opens a count there (${name})`, async ({ page }) => {
    test.setTimeout(180000)
    await page.setViewportSize({ width, height })
    const { business, product, from, to } = await seed()
    await enter(page, business)

    await page.getByRole('button', { name: /คลังต้นทาง/ }).click()
    const contents = page.getByRole('region', { name: 'ของในจุด คลังต้นทาง' })
    await expect(contents).toContainText('10 ชิ้น · 1 SKU')
    await contents.getByRole('button', { name: 'ย้ายของ', exact: true }).click()

    const sheet = page.getByRole('dialog', { name: 'ย้ายของ' })
    await sheet.getByLabel('ไปจุด', { exact: true }).selectOption(to.id)
    await sheet.getByLabel('จำนวน', { exact: true }).fill('11')
    await sheet.getByRole('button', { name: 'ยืนยันย้าย', exact: true }).click()
    await expect(sheet).toContainText('จุดนี้มี 10')
    await sheet.getByLabel('จำนวน', { exact: true }).fill('4')
    await sheet.getByRole('button', { name: 'ยืนยันย้าย', exact: true }).click()

    await expect(page.getByRole('status')).toContainText('ย้าย 4')
    await expect(contents).toContainText('6 ชิ้น · 1 SKU')
    const moved = await prisma.stockMovement.aggregate({ where: { productId: product.id, targetLocationId: to.id }, _sum: { quantity: true } })
    expect(moved._sum.quantity).toBe(4)

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `test-results/fr307-${name}-place.png` })
    if (name === 'phone') {
      await page.goBack()
      await expect(page.getByRole('button', { name: /ยังไม่ระบุจุด/ })).toBeVisible()
      await page.screenshot({ path: 'test-results/fr307-phone-list.png' })
      await page.getByRole('button', { name: /คลังต้นทาง/ }).click()
    }
    await page.getByRole('link', { name: 'ตรวจนับจุดนี้', exact: true }).click()
    await expect(page.getByLabel('จุดจัดเก็บที่ตรวจนับ', { exact: true })).toHaveValue(from.id)
  })
}

test('keeps the sheet while a move is in flight and never resends an unconfirmed one', async ({ page }) => {
  test.setTimeout(180000)
  await page.setViewportSize({ width: 375, height: 812 })
  const { business, to } = await seed()
  await enter(page, business)
  let release
  let posts = 0
  await page.route('**/api/inventory/transfers', async (route) => {
    posts += 1
    await new Promise((resolve) => { release = resolve })
    await route.fulfill({ status: 502, body: 'bad gateway' })
  })
  await page.getByRole('button', { name: /คลังต้นทาง/ }).click()
  await page.getByRole('button', { name: 'ย้ายของ', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'ย้ายของ' })
  await sheet.getByLabel('ไปจุด', { exact: true }).selectOption(to.id)
  await sheet.getByLabel('จำนวน', { exact: true }).fill('2')
  await sheet.getByRole('button', { name: 'ยืนยันย้าย', exact: true }).click()
  await expect.poll(() => posts).toBe(1)

  await page.keyboard.press('Escape')
  await page.goBack()
  await expect(sheet).toBeVisible()
  // The first Back re-arms the layer, so a second one is absorbed too.
  await page.goBack()
  await expect(sheet).toBeVisible()
  await expect(page).toHaveURL(/\/warehouse$/)
  release()
  await expect(sheet).toContainText('ยังยืนยันการย้ายไม่ได้')
  await expect(sheet.getByRole('button', { name: 'ยืนยันย้าย', exact: true })).toBeDisabled()
  expect(posts).toBe(1)
})
