const { test, expect } = require('@playwright/test')
const { loginAsOwner, loginRequest } = require('./e2e-auth')

// @req FR-041, FR-042 - Business-first Overview plus HR / People peer domain.
// @spec ADR-013, PLAN-FR-041-BUSINESS-FIRST-STRATEGY-AND-HR
// @tested tests/e2e/fr041-business-first.spec.js
// api() retries a lost connection, never an answer — see ./reconnecting-request.
const { api } = require('./reconnecting-request')

async function chooseBusiness(page, name = 'Business 01') {
  await loginAsOwner(page)
  await page.getByRole('button', { name: new RegExp(`Open Business ${name}`) }).click()
  await expect(page).toHaveURL(/overview/)
}

test.describe('FR-041/042 Business-first shell', () => {
  test('keeps reserved Operations out of the domain bar', async ({ page }) => {
    // This case exercises navigation. Use the existing real signed-session
    // API fixture; the other cases retain their credential-UI entry coverage.
    const login = await loginRequest(api(page.request))
    expect(login.ok()).toBe(true)
    await page.goto('/businesses')
    await page.getByRole('button', { name: /Open Business Business 01/ }).click()
    await expect(page).toHaveURL(/overview/)
    const bar = page.getByRole('navigation', { name: 'Domains', exact: true })
    await expect(bar.getByRole('link', { name: 'การตลาด', exact: true })).toBeVisible()
    await expect(bar.getByText('Operations', { exact: true })).toHaveCount(0)
    await expect(bar.getByRole('link', { name: 'โปรเจกต์และงาน', exact: true })).toBeVisible()
  })

  test('Business Overview shows strategy and Business-owned Projects, not Group cards', async ({ page }) => {
    await chooseBusiness(page)
    await expect(page.getByRole('heading', { name: 'Business 01 — ภาพรวมธุรกิจ' })).toBeVisible()
    await expect(page.getByTestId('business-strategy')).toBeVisible()
    await expect(page.getByTestId('strategy-horizon-short')).toBeVisible()
    await expect(page.getByTestId('strategy-horizon-medium')).toBeVisible()
    await expect(page.getByTestId('strategy-horizon-long')).toBeVisible()
    await expect(page.getByText('Business 01 Transformation Program', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: /ภาพรวมทั้งเครือ|Group Overview/i })).toHaveCount(0)
    await expect(page.getByText('BUS-004')).toHaveCount(0)
  })

  test('HR / People is a peer domain with a separate People Directory', async ({ page }) => {
    await chooseBusiness(page)
    await page.getByRole('link', { name: 'ทีมงานและบุคลากร' }).first().click()
    await expect(page).toHaveURL(/\/people$/)
    await expect(page.getByRole('heading', { name: 'Business 01 · ทีมงาน' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'การจ้างงาน', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: /สมาชิกที่เข้าถึงได้/ })).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: 'Local Owner' })).toBeVisible()
    await expect(page.getByText(/ทีมโปรเจกต์เป็นมุมมองแยกต่างหาก/)).toBeVisible()
    const projectsWorkLink = page.getByRole('link', { name: 'โปรเจกต์และงาน' }).first()
    await expect(projectsWorkLink).toBeVisible()
    // FR-060 / FR-250 — Projects & Work roots at its Project Management
    // surface; `/overview` remains the Business Home Dashboard.
    await expect(projectsWorkLink).toHaveAttribute('href', '/projects')
  })

  test('strategy and people API contracts stay Business-scoped', async ({ request }) => {
    await loginRequest(api(request))
    const scope = await (await api(request).get('/api/scope')).json()
    const business = scope.businesses.find((item) => item.code === 'BUS-001')
    const strategy = await api(request).get(`/api/business/strategy?businessId=${business.id}`)
    expect(strategy.status()).toBe(200)
    const strategyBody = await strategy.json()
    expect(strategyBody.roadmaps[0].horizons).toHaveLength(3)
    const people = await api(request).get(`/api/people?businessId=${business.id}`)
    expect(people.status()).toBe(200)
    expect((await people.json()).business.code).toBe('BUS-001')
  })
})
