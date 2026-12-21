// @req FR-299 — the mobile app shell below 768px, and the unchanged desktop
// chrome at 768px and above.
// @spec ADR-125 D1, D2, D3, D5
// @tested tests/e2e/fr299-mobile-shell.spec.js
const { test, expect } = require('@playwright/test')
const { loginAsOwner } = require('./e2e-auth')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')

const bottomBar = (page) => page.getByRole('navigation', { name: 'แถบล่าง' })
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function enter(page, width = 390) {
  await page.setViewportSize({ width, height: 844 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: 'Open Business Business 01', exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
}

test.describe('FR-299 mobile app shell', () => {
  for (const width of [375, 390]) {
    test(`renders one header and a labelled bottom bar at ${width}px`, async ({ page }) => {
      await enter(page, width)
      await expect(bottomBar(page).getByRole('link')).toHaveText(['หน้าหลัก', 'ขาย', 'สต็อก', 'งาน'])
      await expect(bottomBar(page).getByRole('button', { name: 'เมนู' })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Domains' })).toBeHidden()
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeHidden()
      await expect(page.locator('header:visible')).toHaveCount(1)
      expect((await page.locator('header:visible').boundingBox()).height).toBe(56)
      expect(await overflow(page)).toBeLessThanOrEqual(1)
    })
  }

  test('reaches other domains and their sidebar sub-pages through the menu sheet and local tabs', async ({ page }) => {
    await enter(page)
    await bottomBar(page).getByRole('button', { name: 'เมนู' }).click()
    const menu = page.getByRole('dialog', { name: 'เมนู' })
    for (const label of ['จัดซื้อ', 'ลูกค้า', 'ข้อมูลตลาด', 'การตลาด', 'ทีมงานและบุคลากร', 'จัดการทรัพย์สิน', 'สตูดิโอ LINE OA', 'ฐานความรู้', 'ระบบแพลตฟอร์ม']) {
      await expect(menu.getByRole('link', { name: label, exact: true })).toBeVisible()
    }
    await expect(menu.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible()
    await expect(menu.getByRole('link', { name: 'My profile' })).toBeVisible()
    await expect(menu.getByRole('group', { name: 'Scope view' })).toBeVisible()

    await menu.getByRole('link', { name: 'ระบบแพลตฟอร์ม', exact: true }).click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(menu).toHaveCount(0)
    const tabs = page.getByRole('navigation', { name: 'ระบบแพลตฟอร์ม sections' })
    await tabs.getByRole('button', { name: 'เพิ่มเติม' }).click()
    await tabs.getByRole('link', { name: 'บันทึกตรวจสอบ', exact: true }).click()
    await expect(page).toHaveURL(/\/audit$/)
    await expect(tabs.getByRole('link', { name: 'บันทึกตรวจสอบ', exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await overflow(page)).toBeLessThanOrEqual(1)

    await bottomBar(page).getByRole('link', { name: 'ขาย', exact: true }).click()
    await expect(page).toHaveURL(/\/commerce$/)
    await page.getByRole('link', { name: 'สูตรคำนวณราคา', exact: true }).click()
    await expect(page).toHaveURL(/\/commerce\/pricing-rules$/)
  })

  test.describe('Business quick switch', () => {
    // The seed holds one Business per Organization and the sheet lists only this
    // Organization's, so this test owns a sibling and removes it again.
    const name = 'Business 01 สาขาสอง'
    let db
    let sibling

    test.beforeAll(async () => {
      db = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
      const first = await db.business.findUniqueOrThrow({ where: { code: 'BUS-001' } })
      const person = await db.person.findUniqueOrThrow({ where: { code: 'PER-OWNER' } })
      sibling = await db.business.create({ data: { code: 'BUS-E2E-FR299', name, tenantId: first.tenantId } })
      await db.membership.create({ data: { personId: person.id, tenantId: first.tenantId, businessId: sibling.id, role: 'OWNER' } })
    })

    test.afterAll(async () => {
      if (sibling) {
        await db.membership.deleteMany({ where: { businessId: sibling.id } })
        await db.business.delete({ where: { id: sibling.id } })
      }
      await db?.$disconnect()
    })

    test('switches Business from the header and keeps the current page', async ({ page }) => {
      await enter(page)
      await bottomBar(page).getByRole('link', { name: 'สต็อก', exact: true }).click()
      await expect(page).toHaveURL(/\/inventory$/)
      await page.getByRole('button', { name: /^เปลี่ยนธุรกิจ/ }).click()
      const sheet = page.getByRole('dialog', { name: 'เปลี่ยนธุรกิจ' })
      await expect(sheet.getByRole('link', { name: 'ดูทุกองค์กรและธุรกิจ' })).toHaveAttribute('href', '/businesses')
      await expect(sheet.getByRole('button', { name: /Business 02/ })).toHaveCount(0)
      await sheet.getByRole('button', { name: new RegExp(name) }).click()
      await expect(sheet).toHaveCount(0)
      await expect(page.getByRole('button', { name: `เปลี่ยนธุรกิจ — ${name}` })).toBeVisible()
      await expect(page).toHaveURL(/\/inventory$/)
    })
  })

  test('uses dark ink on amber and 44px targets below 768px only', async ({ page }) => {
    await enter(page)
    await page.goto('/projects')
    const primary = page.locator('main .btn-primary').first()
    await expect(primary).toHaveCSS('color', 'rgb(26, 23, 16)')
    expect((await primary.boundingBox()).height).toBeGreaterThanOrEqual(44)
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(primary).toHaveCSS('color', 'rgb(255, 255, 255)')
  })

  test('leaves the desktop chrome in place at 768px', async ({ page }) => {
    await enter(page, 768)
    await expect(page.getByRole('navigation', { name: 'Domains' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible()
    await expect(bottomBar(page)).toBeHidden()
    await expect(page.getByRole('button', { name: /^เปลี่ยนธุรกิจ/ })).toBeHidden()
  })
})
