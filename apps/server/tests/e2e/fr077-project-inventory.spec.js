// @req FR-077 — Project Inventory covers happy, empty, error, partial, and unauthorized boundaries.
// @spec SDD-045, ADR-034, ADR-017
// @tested tests/e2e/fr077-project-inventory.spec.js
const { test, expect } = require('@playwright/test')
const { loginAsOwner } = require('./e2e-auth')
// A lost connection is not a result. See the header of this module for the run
// that turned one into a red `main`, and for why only the connection is retried.
const { api } = require('./reconnecting-request')

async function chooseBusiness(page, name = 'Business 01') {
  await loginAsOwner(page)
  await page.getByRole('button', { name: new RegExp(`Open Business ${name}`) }).click()
  await expect(page).toHaveURL(/overview/)
}

test.describe('FR-077 Project Inventory', () => {
  test('happy path renders the additive Inventory entry and operational sections', async ({ page }) => {
    await chooseBusiness(page)
    const resolved = await (await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()

    await page.goto(`/projects/${resolved.id}/inventory`)

    await expect(page.getByRole('heading', { name: resolved.name || /Transformation Program/ })).toBeVisible()
    await expect(page.getByRole('link', { name: 'สินค้าคงคลัง' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText('Progress evidence')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Workstreams' })).toBeVisible()
    await expect(page.getByText('Recent activity')).toBeVisible()
  })

  test('empty Project shows an empty section without treating it as an error', async ({ page }) => {
    await chooseBusiness(page)
    const scope = await (await api(page.request).get('/api/scope')).json()
    const workspace = scope.workspaces.find((item) => item.code === 'WS-B01-MIG')
    const created = await api(page.request).post('/api/projects', {
      data: { workspaceId: workspace.id, businessId: workspace.businessId, name: `Inventory empty ${Date.now()}` },
    })
    expect(created.ok()).toBe(true)
    const project = await created.json()

    await page.goto(`/projects/${project.id}/inventory`)
    await expect(page.getByText('No workstreams recorded.')).toBeVisible()
    await expect(page.getByText('No files recorded.')).toBeVisible()
  })

  test('missing Project shows a recoverable error state', async ({ page }) => {
    await chooseBusiness(page)
    await page.goto('/projects/does-not-exist/inventory')
    const errorAlert = page.locator('div[role="alert"]').filter({ hasText: 'ไม่พบโปรเจกต์ที่ต้องการ' })
    await expect(errorAlert).toContainText('ไม่พบโปรเจกต์ที่ต้องการ')
    await expect(errorAlert).toContainText('ไม่ได้อยู่ในธุรกิจที่คุณเลือก')
  })

  test('limit=1 exposes partial/truncated metadata instead of silently shortening the response', async ({ page }) => {
    await chooseBusiness(page)
    const resolution = await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')
    expect(resolution.ok(), `Project fixture resolution returned HTTP ${resolution.status()}`).toBe(true)
    const resolved = await resolution.json()
    expect(typeof resolved.id, 'Project fixture resolution must provide an id').toBe('string')
    expect(resolved.id.length, 'Project fixture id must not be empty').toBeGreaterThan(0)

    const response = await api(page.request).get(`/api/projects/${resolved.id}/inventory?limit=1`)
    expect(response.ok(), `Inventory limit=1 returned HTTP ${response.status()}: ${response.ok() ? '' : await response.text()}`).toBe(true)
    const body = await response.json()
    expect(body.sections.work.workstreams.status).toBe('PARTIAL')
    expect(body.sections.work.workstreams.truncated).toBe(true)
  })

  test('unauthenticated Inventory reads fail closed', async ({ request }) => {
    const response = await api(request).get('/api/projects/00000000-0000-0000-0000-000000000000/inventory')
    expect(response.status()).toBe(401)
  })
})
