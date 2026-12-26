// @req FR-301 — the counter locks, a reload stays locked, the pending cart
//   survives a change of person, password sign-in is the fallback, a sale locked
//   after itself shows its change first; tablet and phone.
// @spec SDD-115; ADR-127
// @tested tests/e2e/fr301-pos-screen-lock.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')
const { createPosFixture } = require('./pos-fixture')

const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
const CHECKOUT_URL = /\/api\/commerce\/pos\/checkout$/

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})

async function addStaff(business, name) {
  const code = `PER-E2E-LOCK-${Math.random().toString(36).slice(2, 10)}`
  const person = await prisma.person.create({ data: { code, displayName: name } })
  const scope = { personId: person.id, tenantId: business.tenantId, businessId: business.id }
  await prisma.membership.create({ data: { ...scope, role: 'MEMBER', status: 'ACTIVE', domainKeysJson: JSON.stringify(['commerce', 'inventory']) } })
  for (const roleKey of ['SALES_REP', 'INVENTORY_MANAGER']) {
    await prisma.roleBinding.create({ data: { ...scope, roleKey, scopeType: 'BUSINESS', status: 'ACTIVE' } })
  }
  return person
}

async function enterBusiness(page, fixture, viewport) {
  await page.setViewportSize(viewport)
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${fixture.business.name}`, exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
}

/** The owner's own choices, through the API the settings screen calls. */
async function configure(page, business, staff, over = {}) {
  const origin = e2eTarget().baseURL
  const put = async (url, data) => {
    const response = await page.request.put(`${origin}${url}`, { data, headers: { origin } })
    expect(response.status(), await response.text()).toBe(200)
  }
  await put('/api/auth/pos-lock/settings', { businessId: business.id, enabled: true, idleSeconds: 60, lockAfterSale: false, ...over })
  for (const [person, pin] of staff) await put('/api/auth/pos-lock/pins', { businessId: business.id, personId: person.id, pin })
}

const lockScreen = (page) => page.getByRole('dialog', { name: 'จอล็อก' })
const lockButton = (page) => page.getByRole('button', { name: 'ล็อกจอ', exact: true })

async function enterPin(page, name, pin) {
  const screen = lockScreen(page)
  await screen.getByRole('button', { name: new RegExp(name) }).click()
  for (const digit of pin) await screen.getByRole('button', { name: digit, exact: true }).click()
  await screen.getByRole('button', { name: 'ปลดล็อก', exact: true }).click()
}

test.afterAll(async () => { await prisma.$disconnect() })

test.describe('FR-301 POS screen lock', () => {
  test('tablet: reload stays locked, the cart survives a change of person, password is the fallback', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await createPosFixture(prisma)
    const somchai = await addStaff(fixture.business, 'สมชาย')
    const namfon = await addStaff(fixture.business, 'น้ำฝน')
    await enterBusiness(page, fixture, { width: 1024, height: 768 })

    // The owner turns it on and sets staff PINs on the settings screen.
    await page.goto('/commerce/pos/lock')
    await page.getByLabel('เปิดใช้ล็อกจอ', { exact: true }).selectOption('on')
    await expect(page.getByRole('status').filter({ hasText: 'บันทึกแล้ว' })).toBeVisible()
    for (const [name, pin] of [['สมชาย', '4829'], ['น้ำฝน', '739105']]) {
      await page.getByRole('button', { name: `ตั้ง PIN ${name}`, exact: true }).click()
      await page.getByLabel(`PIN ใหม่ของ ${name}`).fill(pin)
      await page.getByRole('button', { name: 'บันทึก PIN', exact: true }).click()
      await expect(page.getByRole('button', { name: `ตั้งใหม่ ${name}`, exact: true })).toBeVisible()
    }
    await shot(page, '1-settings')

    await page.goto('/commerce/pos')
    await expect(lockButton(page)).toBeVisible()
    const checkouts = []
    page.on('request', (r) => { if (r.method() === 'POST' && CHECKOUT_URL.test(r.url())) checkouts.push(r.postDataJSON()) })
    const tile = page.getByTestId('pos-product').filter({ hasText: fixture.yogurt.code })
    const panel = page.getByRole('complementary', { name: 'แผงการขาย' })
    await tile.getByRole('button').click()
    await panel.getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await shot(page, '2-selling')

    await lockButton(page).click()
    await expect(lockScreen(page)).toContainText('มีบิลค้าง 1 รายการ')
    await page.reload()
    await expect(lockScreen(page)).toContainText('จอล็อกอยู่')
    await expect(page.getByTestId('pos-product')).toHaveCount(0)
    expect((await page.request.get(`${e2eTarget().baseURL}/api/viewer`)).status()).toBe(423)
    await shot(page, '3-locked')

    await enterPin(page, 'น้ำฝน', '1111')
    await expect(lockScreen(page)).toContainText('PIN ไม่ถูกต้อง — เหลืออีก 4 ครั้ง')
    await shot(page, '4-wrong-pin')
    for (const digit of '739105') await lockScreen(page).getByRole('button', { name: digit, exact: true }).click()
    await lockScreen(page).getByRole('button', { name: 'ปลดล็อก', exact: true }).click()
    await expect(lockScreen(page)).toHaveCount(0)
    await expect(page.getByTestId('pos-lock-user')).toContainText('น้ำฝน')
    await expect(panel.getByLabel('ราคา/หน่วย 1', { exact: true })).toHaveValue('45')
    expect(checkouts).toHaveLength(0)

    // Without a reload the next person keeps the same page and cart.
    await lockButton(page).click()
    await enterPin(page, 'สมชาย', '4829')
    await expect(page.getByTestId('pos-lock-user')).toContainText('สมชาย')
    await panel.getByRole('button', { name: /^รับเงิน/ }).click()
    await panel.getByRole('button', { name: 'พอดี', exact: true }).click()
    await panel.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(panel.getByRole('status')).toHaveText('ยืนยันแล้ว')
    expect(checkouts).toHaveLength(1)
    expect(checkouts[0].actingPersonId).toBe(somchai.id)
    await panel.getByRole('button', { name: 'ขายบิลต่อไป', exact: true }).click()
    await expect(lockScreen(page)).toHaveCount(0)

    // A PIN is cashier access only, on the counter's pages only.
    await page.goto('/overview')
    await expect(page).toHaveURL(/\/commerce\/pos$/)

    await lockButton(page).click()
    await lockScreen(page).getByRole('button', { name: /เข้าสู่ระบบด้วยรหัสผ่าน/ }).click()
    await expect(page).toHaveURL(/\/login/)
    expect(namfon.id).toBeTruthy()
  })

  test('phone: warns before the idle lock, and shows the change before locking after a sale', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await createPosFixture(prisma)
    const namfon = await addStaff(fixture.business, 'น้ำฝน')
    await enterBusiness(page, fixture, { width: 375, height: 812 })
    await configure(page, fixture.business, [[namfon, '739105']], { lockAfterSale: true })
    await page.clock.install()
    await page.goto('/commerce/pos')
    await expect(lockButton(page)).toBeVisible()

    const card = page.getByTestId('pos-product').filter({ hasText: fixture.yogurt.code })
    await card.getByRole('button').click()
    await page.clock.fastForward(52000)
    await expect(page.getByRole('alert').filter({ hasText: 'จะล็อกจอใน' })).toBeVisible()
    await shot(page, '5-phone-warning')
    await page.getByRole('button', { name: 'ใช้งานต่อ', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'จะล็อกจอใน' })).toHaveCount(0)
    await page.clock.fastForward(65000)
    await expect(lockScreen(page)).toBeVisible()
    await shot(page, '6-phone-locked')
    await enterPin(page, 'น้ำฝน', '739105')
    await expect(lockScreen(page)).toHaveCount(0)

    await page.getByRole('button', { name: /^ตะกร้า \d+ ชิ้น/ }).click()
    await page.getByRole('dialog', { name: /^ตะกร้า/ }).getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await page.getByRole('dialog', { name: /^ตะกร้า/ }).getByRole('button', { name: /^รับเงิน/ }).click()
    await page.getByRole('button', { name: 'พอดี', exact: true }).click()
    await page.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(page.getByRole('button', { name: 'ขายบิลต่อไป', exact: true })).toBeVisible()
    await expect(lockScreen(page)).toHaveCount(0)
    await shot(page, '7-phone-change')
    await page.getByRole('button', { name: 'ขายบิลต่อไป', exact: true }).click()
    await expect(lockScreen(page)).toBeVisible()
    await expect(lockScreen(page)).not.toContainText('มีบิลค้าง')
  })

  test('a second tab never keeps the previous person, and only the counter stays mounted under the lock', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await createPosFixture(prisma)
    const namfon = await addStaff(fixture.business, 'น้ำฝน')
    await enterBusiness(page, fixture, { width: 1280, height: 800 })

    // A server without the pepper says why the lock cannot be turned on.
    await page.route('**/api/auth/pos-lock/settings', (route) => (route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: { error: 'PIN_UNAVAILABLE' } })
      : route.fallback()))
    await page.goto('/commerce/pos/lock')
    await page.getByLabel('เปิดใช้ล็อกจอ', { exact: true }).selectOption('on')
    await expect(page.getByRole('alert').filter({ hasText: 'ZURI_PIN_PEPPER' })).toBeVisible()
    await page.unroute('**/api/auth/pos-lock/settings')

    await configure(page, fixture.business, [[namfon, '739105']])
    await page.goto('/commerce/pos')
    await expect(lockButton(page)).toBeVisible()
    const other = await page.context().newPage()
    await other.goto('/commerce/pos/lock')
    await expect(other.getByRole('heading', { name: 'ล็อกจอเครื่องขาย' })).toBeVisible()
    await other.evaluate(() => { window.__stale = true })

    await lockButton(page).click()
    await expect(lockScreen(other)).toBeVisible()
    await expect(other.getByRole('heading', { name: 'ล็อกจอเครื่องขาย' })).toHaveCount(0)

    await enterPin(page, 'น้ำฝน', '739105')
    await expect(page.getByTestId('pos-lock-user')).toContainText('น้ำฝน')
    await expect.poll(() => other.evaluate(() => window.__stale ?? null).catch(() => 'loading'), { timeout: 30000 }).toBeNull()
    await other.close()
  })

  test('leaving the counter during the after-sale hold shows the lock screen, not a blank page', async ({ page }) => {
    test.setTimeout(180000)
    const fixture = await createPosFixture(prisma)
    const namfon = await addStaff(fixture.business, 'น้ำฝน')
    await enterBusiness(page, fixture, { width: 1024, height: 768 })
    await configure(page, fixture.business, [[namfon, '739105']], { lockAfterSale: true })
    await page.goto('/commerce/pos')
    await expect(lockButton(page)).toBeVisible()

    const panel = page.getByRole('complementary', { name: 'แผงการขาย' })
    await page.getByTestId('pos-product').filter({ hasText: fixture.yogurt.code }).getByRole('button').click()
    await panel.getByLabel('ราคา/หน่วย 1', { exact: true }).fill('45')
    await panel.getByRole('button', { name: /^รับเงิน/ }).click()
    await panel.getByRole('button', { name: 'พอดี', exact: true }).click()
    await panel.getByRole('button', { name: /^บันทึกการขาย/ }).click()
    await expect(panel.getByRole('button', { name: 'ขายบิลต่อไป', exact: true })).toBeVisible()
    await expect(lockScreen(page)).toHaveCount(0)

    // A client-side navigation: a full load would drop the hold by itself.
    await page.locator('a[href^="/commerce"]:not([href="/commerce/pos"]):visible').first().click()
    await expect(page).not.toHaveURL(/\/commerce\/pos$/)
    await expect(lockScreen(page)).toBeVisible()
  })
})
