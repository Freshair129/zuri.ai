// @req FR-299 — the Business overview below 768px: attention first, figures two
//   per row, domains, folded sections, empty and failure states; desktop keeps
//   its page.
// @req FR-060
// @spec ADR-125 D4, D5, open item 1
// @tested tests/e2e/fr299-mobile-overview.spec.js
const path = require('node:path')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const PROJECTS_URL = /\/api\/projects\?/

async function enter(page, { width = 375, business = 'Business 01' } = {}) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${business}`, exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
}

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => Math.max(
    ...[document.documentElement, document.querySelector('main')].filter(Boolean).map((el) => el.scrollWidth - el.clientWidth),
  ))
  expect(overflow).toBeLessThanOrEqual(1)
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true })

test.describe('FR-299 mobile overview', () => {
  test('shows attention first, then the figures, domains and folded sections', async ({ page }) => {
    await enter(page)
    const main = page.locator('main')
    await expect(heading(page, 'ภาพรวมธุรกิจ')).toBeVisible()
    await expect(heading(page, 'เรื่องที่ต้องดูแล')).toBeVisible()
    await expect(main.locator('dl > div')).toHaveCount(4)
    const [first, second] = await Promise.all([0, 1].map((i) => main.locator('dl > div').nth(i).boundingBox()))
    expect(first.y).toBe(second.y)
    await expect(heading(page, 'ด้านของธุรกิจ')).toBeVisible()
    await expect(main.getByRole('link', { name: /^จัดการคำสั่งซื้อ/ })).toHaveAttribute('href', '/commerce')
    await expectNoSidewaysScroll(page)
    await shot(page, 'overview')

    // A folded section draws only once opened.
    await expect(page.getByTestId('business-strategy')).toHaveCount(0)
    const plan = main.getByRole('button', { name: 'ทิศทางธุรกิจ · แผนและเป้าหมาย' })
    expect((await plan.boundingBox()).height).toBeGreaterThanOrEqual(48)
    await plan.click()
    await expect(page.getByTestId('business-strategy')).toBeVisible()
    await page.getByTestId('business-strategy').getByRole('button', { name: /แก้ไขแผน/ }).click()
    const field = page.getByRole('dialog').locator('input').first()
    await expect(field).toHaveCSS('font-size', '16px')
    expect((await field.boundingBox()).height).toBeGreaterThanOrEqual(48)
    await page.getByRole('button', { name: 'Close dialog' }).click()

    for (const name of ['ตัวชี้วัดธุรกิจ', 'ติดตามเป้าหมายประจำสัปดาห์', 'สรุปและสุขภาพธุรกิจ', 'โปรเจกต์ทั้งหมด', 'รูปแบบการทำงาน']) {
      await main.getByRole('button', { name, exact: true }).click()
    }
    await expect(page.getByTestId('business-wig-execution')).toBeVisible()
    await expectNoSidewaysScroll(page)
    await shot(page, 'overview-sections')
  })

  test.describe('new Business', () => {
    const name = 'ร้านใหม่ FR299'
    let db
    let business

    test.beforeAll(async () => {
      db = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
      const first = await db.business.findUniqueOrThrow({ where: { code: 'BUS-001' } })
      const person = await db.person.findUniqueOrThrow({ where: { code: 'PER-OWNER' } })
      business = await db.business.create({ data: { code: 'BUS-E2E-OVERVIEW', name, tenantId: first.tenantId } })
      await db.membership.create({ data: { personId: person.id, tenantId: first.tenantId, businessId: business.id, role: 'OWNER' } })
    })

    test.afterAll(async () => {
      if (business) {
        await db.membership.deleteMany({ where: { businessId: business.id } })
        await db.business.delete({ where: { id: business.id } })
      }
      await db?.$disconnect()
    })

    test('offers one next step instead of rows of zeros', async ({ page }) => {
      await enter(page, { business: name })
      const main = page.locator('main')
      await expect(heading(page, 'ธุรกิจนี้ยังไม่มีข้อมูลให้สรุป')).toBeVisible()
      await expect(main.locator('dl')).toHaveCount(0)
      await expect(heading(page, 'เรื่องที่ต้องดูแล')).toHaveCount(0)
      await expect(main.locator('.btn-primary')).toHaveCount(1)
      await expectNoSidewaysScroll(page)
      await shot(page, 'overview-empty')
      await main.getByRole('link', { name: 'สร้างโปรเจกต์แรก', exact: true }).click()
      await expect(page).toHaveURL(/\/projects\/new$/)
    })
  })

  test('explains a failed load and a refused one, and retries', async ({ page }) => {
    await page.route(PROJECTS_URL, (route) => route.fulfill({ status: 500, json: { error: 'INTERNAL' } }))
    await enter(page)
    await expect(page.getByRole('alert').filter({ hasText: 'โหลดภาพรวมธุรกิจไม่สำเร็จ' })).toBeVisible()
    await shot(page, 'overview-error')
    await page.unroute(PROJECTS_URL)
    await page.getByRole('button', { name: 'ลองใหม่' }).click()
    await expect(heading(page, 'เรื่องที่ต้องดูแล')).toBeVisible()

    await page.route(PROJECTS_URL, (route) => route.fulfill({ status: 404, json: { error: 'Business not found' } }))
    await page.reload()
    await expect(page.getByRole('alert').filter({ hasText: 'คุณยังไม่มีสิทธิ์ดูภาพรวมของธุรกิจนี้' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'เลือกธุรกิจอื่น' })).toHaveAttribute('href', '/businesses')
    await shot(page, 'overview-denied')
  })

  test('keeps the desktop page at 768px', async ({ page }) => {
    await enter(page, { width: 768 })
    await expect(page.getByRole('heading', { name: /Business 01 — ภาพรวมธุรกิจ/ })).toBeVisible()
    await expect(heading(page, 'สุขภาพธุรกิจ')).toBeVisible()
    await expect(page.getByTestId('business-strategy')).toBeVisible()
    await expect(page.locator('.phone-overview')).toHaveCount(0)
  })
})
