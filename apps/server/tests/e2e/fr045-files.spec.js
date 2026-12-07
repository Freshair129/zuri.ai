// @req FR-045, FR-250 - Business File Manager is a การประสานทรัพยากร
// surface inside the selected BusinessShell.
// @spec SDD-023, ADR-016, SEC-007
// @tested tests/e2e/fr045-files.spec.js
const { test, expect } = require('@playwright/test')
const { loginAsOwner, loginRequest } = require('./e2e-auth')
// api() retries a lost connection, never an answer — see ./reconnecting-request.
const { api } = require('./reconnecting-request')

async function chooseBusiness(page) {
  await loginAsOwner(page)
  await page.getByRole('button', { name: /Open Business Business 01/i }).click()
  await expect(page).toHaveURL(/overview/)
}

test.describe('FR-045 Business File Manager', () => {
  test('opens Files inside การประสานทรัพยากร with mount and managed-file controls', async ({ page }) => {
    await chooseBusiness(page)
    // FR-060 / FR-250 — landing is Business Home; Files is a Resource
    // Coordination Business destination.
    await page.getByRole('link', { name: 'โปรเจกต์และงาน' }).first().click()
    await expect(page).toHaveURL(/\/projects$/)
    await page.getByRole('navigation', { name: 'โปรเจกต์และงาน modules' })
      .getByRole('link', { name: 'การประสานทรัพยากร', exact: true }).click()
    await expect(page).toHaveURL(/\/files$/)
    await expect(page.getByRole('heading', { name: 'ไฟล์', exact: true })).toBeVisible()
    await expect(page.getByLabel('โฟลเดอร์หลักบน Windows (พาธเต็ม)')).toBeVisible()
    await expect(page.getByRole('button', { name: 'เพิ่มไฟล์' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'ดูตัวอย่างการกระทบยอด' })).toBeVisible()
  })

  test('fails a Business aggregation request outside the viewer scope', async ({ request }) => {
    await loginRequest(api(request))
    const response = await api(request).get('/api/business/files?businessId=not-visible')
    expect(response.status()).toBe(400)
    expect((await response.json()).error).toMatch(/not visible/i)
  })
})
