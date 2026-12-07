// @req FR-040, FR-068 — Project Work views expose Structure Plan, Dependency
// Map and the Human-visible Execution Roadmap.
// @spec SDD-019, ADR-012, ADR-028
// Regression check for the doc-graph drift-self-invalidation fix (see
// .brain/rca/2026-09-07-monorepo-graph-stale-on-fresh-checkout.md): editing
// this comment changes this file's hash, which used to bake a non-empty
// drift.changed entry into the committed docs/.doc-graph.json.

const { test, expect } = require('@playwright/test')
const { loginAsOwner } = require('./e2e-auth')
// api() retries a lost connection, never an answer — see ./reconnecting-request.
const { api } = require('./reconnecting-request')

async function chooseBusiness(page, name = 'Business 01') {
  await loginAsOwner(page)
  await page.getByRole('button', { name: new RegExp(`Open Business ${name}`) }).click()
  await expect(page).toHaveURL(/overview/)
}

test.describe('FR-040 Project Work views', () => {
  test('keeps WBS and Dependency Map inside the การจัดการงาน module shell', async ({ page }) => {
    await chooseBusiness(page)
    const resolved = await (await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()
    const projectId = resolved.id

    await page.goto(`/projects/${projectId}/structure`)
    await expect(page.getByRole('navigation', { name: 'โปรเจกต์และงาน modules' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'การจัดการงาน', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('navigation', { name: 'Project work views' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'ส่วนย่อยของโปรเจกต์ การจัดการโปรเจกต์' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'ส่วนย่อยของโปรเจกต์ การประสานทรัพยากร' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Project views' })).toHaveCount(0)
    await expect(page.getByRole('tree', { name: /work breakdown structure/i })).toBeVisible()

    await page.getByRole('navigation', { name: 'Project work views' }).getByRole('link', { name: 'แผนผังความเชื่อมโยง' }).click()
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/dependencies$`))
    await expect(page.getByRole('heading', { name: 'แผนผังความเชื่อมโยง' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'รายการเส้นเชื่อมความเชื่อมโยง' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Project work views' })).toBeVisible()
  })

  // @req FR-006, FR-250 — the Work sub-view bar and the six-module sidebar
  // render together on every project Work route. Only the selected module's
  // local views are shown, and the retired full Project row is absent.
  // @spec SDD-019, ADR-012
  test('names its Work sub-views inside การจัดการงาน without the retired Project row', async ({ page }) => {
    await chooseBusiness(page)
    const resolved = await (await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()

    await page.goto(`/projects/${resolved.id}/structure`)

    // The bar is a named landmark, so its links are addressable as a group.
    const workViews = page.getByRole('navigation', { name: 'Project work views' })
    await expect(workViews).toBeVisible()

    for (const label of ['แผนการดำเนินงาน', 'โครงสร้างงาน', 'บอร์ด', 'รายการงาน', 'ตารางเวลา', 'หมุดหมาย', 'แผนผังความเชื่อมโยง']) {
      await expect(workViews.getByRole('link', { name: label, exact: true })).toBeVisible()
      // Unscoped: exactly one link on the whole page answers to this name.
      await expect(page.getByRole('link', { name: label, exact: true })).toHaveCount(1)
    }

    await expect(page.getByRole('navigation', { name: 'Project sections' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'หมุดหมายและเกต', exact: true })).toHaveCount(0)

    await workViews.getByRole('link', { name: 'หมุดหมาย' }).click()
    await expect(page).toHaveURL(new RegExp(`/projects/${resolved.id}/milestones$`))
    await expect(page.getByRole('heading', { name: 'หมุดหมายและเกต' })).toBeVisible()
  })

  test('renders the read-only Execution Roadmap over the same Project graph', async ({ page }) => {
    await chooseBusiness(page)
    const resolved = await (await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()

    await page.goto(`/projects/${resolved.id}/roadmap`)
    await expect(page.getByRole('heading', { name: 'ผลลัพธ์ของโปรเจกต์' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'เป้าหมายธุรกิจ' })).toBeVisible()
    await expect(page.getByText('แผนการดำเนินงาน', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('ความเชื่อมโยงและสิ่งที่ติดขัด')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'การปิดงาน' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'แผนการดำเนินงาน' })).toBeVisible()
  })

  test('clicks every Work view and keeps one current destination', async ({ page }) => {
    await chooseBusiness(page)
    const resolved = await (await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()
    const projectId = resolved.id
    const views = [
      ['แผนการดำเนินงาน', 'roadmap'],
      ['โครงสร้างงาน', 'structure'],
      ['บอร์ด', 'board'],
      ['รายการงาน', 'all-work'],
      ['ตารางเวลา', 'timeline'],
      ['หมุดหมาย', 'milestones'],
      ['แผนผังความเชื่อมโยง', 'dependencies'],
    ]

    await page.goto(`/projects/${projectId}/structure`)
    for (const [label, suffix] of views) {
      const bar = page.getByRole('navigation', { name: 'Project work views' })
      await bar.getByRole('link', { name: label, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/${suffix}$`))
      await expect(page.getByRole('navigation', { name: 'Project work views' }).getByRole('link', { name: label, exact: true })).toHaveAttribute('aria-current', 'page')
    }
  })

  test('keeps the graph inside a scrollable canvas on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await chooseBusiness(page)
    const resolved = await (await api(page.request).get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()

    await page.goto(`/projects/${resolved.id}/dependencies`)
    await page.waitForLoadState('networkidle')

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
    await expect(page.locator('[class*=graphViewport]')).toHaveCount(1)
    await expect(page.getByRole('region', { name: 'รายการเส้นเชื่อมความเชื่อมโยง' })).toBeVisible()
  })
})
