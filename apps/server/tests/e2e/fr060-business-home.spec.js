// @req FR-060 — Business Home Dashboard rendered in a real browser.
// @spec SDD-033 — reserved domains must never render a number.
// @tested tests/e2e/fr060-business-home.spec.js
const { test, expect } = require('@playwright/test')
const { loginAsOwner } = require('./e2e-auth')

async function openBusinessHome(page) {
  await loginAsOwner(page)
  await page.getByRole('button', { name: /Open Business Business 01/i }).click()
  await expect(page).toHaveURL(/\/overview$/)
}

test.describe('FR-060 Business Home', () => {
  test('is the landing slot and renders briefing, health and attention queue', async ({ page }) => {
    await openBusinessHome(page)

    // The slot itself: first in the domain bar, and this page belongs to it.
    const bar = page.getByRole('navigation', { name: 'Domains' })
    await expect(bar.getByRole('link', { name: 'หน้าหลักธุรกิจ' })).toBeVisible()
    await expect(page.getByRole('heading', { name: /Business 01 — ภาพรวมธุรกิจ/ })).toBeVisible()

    await expect(page.getByRole('heading', { name: 'สรุปจาก Zuri' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'สุขภาพธุรกิจ' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'เรื่องที่ต้องดูแล' })).toBeVisible()

    // Match coverage to the actual rendered domain rows and numeric signals.
    // Registry-to-read-model parity is checked by Vitest, which can load the
    // ESM icon registry; Playwright must not import that UI module in CommonJS.
    const healthCard = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'สุขภาพธุรกิจ', exact: true }) })
    const rows = healthCard.locator('.grid > div')
    const scores = await rows.locator(':scope > div > span:last-child').allTextContents()
    const total = await rows.count()
    const measured = scores.filter((score) => /^\d+$/.test(score.trim())).length
    expect(total).toBeGreaterThan(0)
    expect(measured).toBeGreaterThan(0)
    expect(measured).toBeLessThanOrEqual(total)
    await expect(page.getByText(new RegExp(`${measured} จาก ${total} ด้าน`)).first()).toBeVisible()

    await page.screenshot({ path: 'output/playwright/fr060-business-home.png', fullPage: true })
  })

  test('renders reserved domains as reserved, never as a zero', async ({ page }) => {
    await openBusinessHome(page)

    // Labels come from domainLabelTh (src/lib/presentation/labels-th.js), the
    // same function the Business Home health cards render with.
    for (const label of ['ออเดอร์และการขาย', 'ลูกค้า', 'การตลาด', 'งานปฏิบัติการ', 'คลังสินค้า']) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
    }
    // Each reserved slot (`soon: true` in src/config/domains.js) renders as a
    // dashed card with a dash for its score and the read model's reserved
    // signal. The names and count are pinned together so a slot being added or
    // shipped requires this assertion to be reviewed.
    const reservedSignal = 'ยังไม่เปิดให้ใช้งาน'
    const reservedDomainLabels = ['งานปฏิบัติการ', 'คลังสินค้า']
    for (const label of reservedDomainLabels) {
      const card = page.locator('div.rounded-xl.border-dashed').filter({ hasText: new RegExp(`^${label}`) }).first()
      await expect(card).toContainText(reservedSignal)
      await expect(card).toContainText('—')
      // Never a number: a zero would read as "measured and bad", not "not built".
      await expect(card).not.toContainText(/\d/)
    }
    await expect(page.getByText(reservedSignal, { exact: true })).toHaveCount(reservedDomainLabels.length)

    // @req FR-091 — Customer is an available module, not a reserved slot.
    const crmCard = page.locator('div.rounded-xl').filter({ hasText: /^ลูกค้า/ }).first()
    await expect(crmCard).not.toContainText(reservedSignal)
  })

  test('Projects & Work is a separate slot with six logical modules', async ({ page }) => {
    await openBusinessHome(page)

    const projectsWork = page.getByRole('navigation', { name: 'Domains' }).getByRole('link', { name: 'โปรเจกต์และงาน' })
    await expect(projectsWork).toHaveAttribute('href', '/projects')
    await projectsWork.click()
    await expect(page).toHaveURL(/\/projects$/)
    const modules = page.getByRole('navigation', { name: 'โปรเจกต์และงาน modules' })
    await expect(modules.getByRole('link', { name: 'การจัดการโปรเจกต์', exact: true })).toHaveAttribute('href', '/projects')
    await expect(modules.getByRole('link', { name: 'การจัดการงาน', exact: true })).toHaveAttribute('href', '/work')
    await expect(modules.getByRole('link', { name: 'การประสานทรัพยากร', exact: true })).toHaveAttribute('href', '/files')
    await expect(modules.getByRole('button', { name: /การออกแบบการส่งมอบ/ })).toBeVisible()
    await expect(modules.getByRole('link', { name: 'ธรรมาภิบาลการส่งมอบ', exact: true })).toHaveAttribute('href', '/governance')
    await expect(modules.getByRole('button', { name: /การส่งมอบด้วยเอเจนต์/ })).toBeVisible()
    // Projects & Work must not offer the Business Home page as one of its
    // module-local destinations.
    await expect(page.locator('aside').getByRole('link', { name: 'Overview' })).toHaveCount(0)
  })
})
