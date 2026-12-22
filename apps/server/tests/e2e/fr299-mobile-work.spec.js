// @req FR-299 — the project board and work list below 768px: one status at a
//   time, move without dragging, grouped rows, filters, Back, empty and error
//   states; desktop keeps its board and table.
// @req FR-063, FR-005, FR-085
// @spec ADR-125 D4, D5, D6
// @tested tests/e2e/fr299-mobile-work.spec.js
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

const db = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
let project, stream

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})
const WORK_URL = /\/api\/work\?/
const level = (page) => page.evaluate(() => window.history.state?.zuriLayer || 0)

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.querySelector('main'), ...document.querySelectorAll('[role="dialog"]')]
    return Math.max(...boxes.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

/** An isolated project in Business 01, with the given `[title, status]` work. */
async function open(page, work, view = 'board', width = 375) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: /Open Business Business 01/ }).click()
  await expect(page).toHaveURL(/\/overview$/)
  const seed = await (await page.request.get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json()
  const base = await db.project.findUnique({ where: { id: seed.id } })
  project = await db.project.create({ data: { code: `M-${randomUUID().slice(0, 8)}`, name: 'เปิดสาขา 2', workspaceId: base.workspaceId, businessId: base.businessId } })
  stream = await db.workstream.create({ data: { code: randomUUID(), name: 'งานตกแต่งร้าน', projectId: project.id, executionMode: 'SOFTWARE_SPRINT', progressStrategy: 'TASK_WEIGHT' } })
  for (const [title, status] of work) {
    await db.workItem.create({ data: { code: randomUUID().slice(0, 8), title, status, subtype: 'TASK', weight: 3, workstreamId: stream.id } })
  }
  await page.goto(`/projects/${project.id}/${view}`)
}
const stored = async (title) => (await db.workItem.findFirst({ where: { workstreamId: stream.id, title } })).status

const WORK = [['ติดตั้งเคาน์เตอร์และตู้โชว์', 'IN_PROGRESS'], ['เดินระบบไฟและแสงสว่าง', 'BLOCKED'], ['ขอใบอนุญาตจำหน่ายอาหาร', 'PLANNED'], ['สำรวจพื้นที่', 'DONE']]

test.describe('FR-299 mobile work', () => {
  test.afterEach(async () => {
    if (stream) {
      await db.workItem.deleteMany({ where: { workstreamId: stream.id } })
      await db.workstream.deleteMany({ where: { id: stream.id } })
    }
    if (project) await db.project.deleteMany({ where: { id: project.id } })
    stream = project = undefined
  })
  test.afterAll(() => db.$disconnect())

  test.use({ hasTouch: true })

  test('shows one status at a time and moves a card without dragging', async ({ page }) => {
    test.setTimeout(120000)
    await open(page, WORK)
    await expect(page.getByRole('heading', { name: 'เปิดสาขา 2' })).toBeVisible()
    await expect(page.getByTestId('board-summary')).toHaveText('4 งาน · เสร็จแล้ว 1 · ติดขัด 1')
    await expect(page.getByRole('heading', { name: 'กำลังทำ · 1' })).toBeVisible()
    await expect(page.getByText('3 จาก 7 สถานะ')).toBeVisible()
    await expect(page.locator('[data-work-card]')).toHaveCount(1)
    await expect(page.locator('header[data-project-id]')).toBeHidden()
    await expectNoSidewaysScroll(page)
    await shot(page, 'board')

    await page.getByRole('button', { name: 'สถานะถัดไป' }).click()
    await expect(page.getByRole('heading', { name: 'รอตรวจ · 0' })).toBeVisible()
    await expect(page.getByText('ไม่มีงานในสถานะนี้')).toBeVisible()
    await page.getByRole('button', { name: 'สถานะก่อนหน้า' }).click()

    // A swipe to the left goes to the next status.
    await page.getByRole('list', { name: 'งานสถานะ กำลังทำ' }).evaluate((node) => {
      const fire = (type, key, x) => node.dispatchEvent(new TouchEvent(type, { bubbles: true, [key]: [new Touch({ identifier: 1, target: node, clientX: x, clientY: 100 })] }))
      fire('touchstart', 'touches', 300)
      fire('touchend', 'changedTouches', 100)
    })
    await expect(page.getByRole('heading', { name: 'รอตรวจ · 0' })).toBeVisible()
    await page.getByRole('button', { name: 'สถานะก่อนหน้า' }).click()

    await page.getByRole('button', { name: `ย้ายสถานะ ${WORK[0][0]}` }).click()
    const sheet = page.getByRole('dialog', { name: 'ย้ายสถานะ' })
    await expect(sheet.getByRole('radio')).toHaveCount(7)
    await expect(sheet.getByRole('button', { name: 'ย้าย', exact: true })).toBeDisabled()
    await sheet.getByRole('radio', { name: 'รอตรวจ' }).check()

    // A refused save keeps the sheet and the choice.
    await page.route(/\/api\/work\/[^?]+$/, (route) => (route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, json: { error: 'INTERNAL' } }) : route.fallback()))
    await sheet.getByRole('button', { name: 'ย้าย', exact: true }).click()
    await expect(sheet.getByRole('alert')).toContainText('ย้ายสถานะไม่สำเร็จ')
    await expect(sheet.getByRole('radio', { name: 'รอตรวจ' })).toBeChecked()
    await expectNoSidewaysScroll(page)
    await shot(page, 'move-error')
    await page.unroute(/\/api\/work\/[^?]+$/)

    await sheet.getByRole('button', { name: 'ย้าย', exact: true }).click()
    await expect(sheet).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: 'ไป รอตรวจ แล้ว' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'กำลังทำ · 0' })).toBeVisible()
    expect(await stored(WORK[0][0])).toBe('REVIEW')
  })

  test('closes one overlay per Back press and keeps the other views reachable', async ({ page }) => {
    await open(page, WORK)
    const sheet = page.getByRole('dialog', { name: 'ย้ายสถานะ' })
    await page.getByRole('button', { name: `ย้ายสถานะ ${WORK[0][0]}` }).click()
    await expect.poll(() => level(page)).toBe(1)
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(page).toHaveURL(/\/board$/)

    await page.getByRole('button', { name: `เปิดรายละเอียด ${WORK[0][0]}` }).click()
    const editor = page.getByRole('dialog', { name: WORK[0][0] })
    const title = editor.getByLabel('ชื่องาน')
    await expect(title).toHaveCSS('font-size', '16px')
    expect((await title.boundingBox()).height).toBeGreaterThanOrEqual(48)
    await shot(page, 'detail')
    await page.goBack()
    await expect(editor).toHaveCount(0)
    await expect(page).toHaveURL(/\/board$/)
    expect(await level(page)).toBe(0)

    const views = page.getByRole('navigation', { name: 'Project work views' })
    await views.getByRole('button', { name: 'มุมมองอื่น' }).click()
    for (const name of ['แผนการดำเนินงาน', 'โครงสร้างงาน', 'ตารางเวลา', 'หมุดหมาย', 'แผนผังความเชื่อมโยง']) {
      await expect(views.getByRole('link', { name, exact: true })).toBeVisible()
    }
    await expect(views.locator(`a[href$="/import"]`)).toBeVisible()
    await expectNoSidewaysScroll(page)
    await shot(page, 'other-views')
    await views.getByRole('link', { name: 'รายการ', exact: true }).click()
    await expect(page).toHaveURL(/\/all-work$/)
  })

  test('lists work grouped by stream, filters it and moves a row', async ({ page }) => {
    await open(page, WORK, 'all-work')
    await expect(page.getByRole('heading', { name: 'งานตกแต่งร้าน · 3 งาน' })).toBeVisible()
    await expect(page.getByTestId('work-row')).toHaveCount(3)
    await expect(page.locator('main table')).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    await expect(page.getByRole('button', { name: 'งานใหม่', exact: true })).toHaveCSS('color', 'rgb(26, 23, 16)')
    await shot(page, 'list')

    await page.getByRole('button', { name: /^ติดขัด 1$/ }).click()
    await expect(page.getByTestId('work-row')).toHaveCount(1)
    await page.getByRole('button', { name: /^ติดขัด 1$/ }).click()
    await expect(page.getByTestId('work-row')).toHaveCount(4)

    await page.getByRole('button', { name: 'ตัวกรอง', exact: true }).click()
    const filters = page.getByRole('dialog', { name: 'ตัวกรอง' })
    const search = filters.getByLabel('ค้นหารายการงาน')
    await expect(search).toHaveCSS('font-size', '16px')
    expect((await search.boundingBox()).height).toBe(48)
    await search.fill('ใบอนุญาต')
    await shot(page, 'filters')
    await page.goBack()
    await expect(filters).toHaveCount(0)
    await expect(page.getByTestId('work-row')).toHaveCount(1)

    await page.getByTestId('work-row').click()
    const sheet = page.getByRole('dialog', { name: 'ย้ายสถานะ' })
    await shot(page, 'move')
    await sheet.getByRole('radio', { name: 'พร้อมเริ่ม' }).check()
    await sheet.getByRole('button', { name: 'ย้าย', exact: true }).click()
    await expect(sheet).toHaveCount(0)
    expect(await stored(WORK[2][0])).toBe('READY')

    // The three desktop intake actions stay reachable, and Back closes them.
    await page.getByRole('button', { name: 'งานใหม่', exact: true }).click()
    await shot(page, 'add')
    await page.getByRole('dialog', { name: 'เพิ่มงาน' }).getByRole('button', { name: 'งานใหม่หนึ่งรายการ' }).click()
    const task = page.getByRole('dialog', { name: /Create Task/ })
    await expect(task).toBeVisible()
    await expect.poll(() => level(page)).toBe(1)
    await page.goBack()
    await expect(task).toHaveCount(0)
    await expect(page).toHaveURL(/\/all-work$/)
  })

  test('lists every project on the global work page', async ({ page }) => {
    await open(page, WORK, 'all-work')
    await page.goto('/work')
    await expect(page.getByRole('heading', { name: 'งานทั้งหมด', level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { name: /^เปิดสาขา 2 · งานตกแต่งร้าน · 3 งาน$/ })).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    await shot(page, 'global-list')
  })

  test('shows the empty, load-failure and no-permission states', async ({ page }) => {
    let answer = null
    await page.route(WORK_URL, (route) => (answer ? route.fulfill(answer) : route.fallback()))
    await open(page, [])
    await expect(page.getByText('ยังไม่มีงานในโปรเจกต์นี้')).toBeVisible()
    await shot(page, 'empty')

    answer = { status: 500, json: { error: 'INTERNAL' } }
    await page.reload()
    await expect(page.getByText('โหลดบอร์ดไม่สำเร็จ')).toBeVisible()
    await shot(page, 'error-load')
    answer = null
    await page.getByRole('button', { name: 'ลองใหม่' }).click()
    await expect(page.getByText('ยังไม่มีงานในโปรเจกต์นี้')).toBeVisible()

    answer = { status: 404, json: { error: 'Project not found' } }
    await page.reload()
    await expect(page.getByText('คุณยังไม่มีสิทธิ์ดูงานของโปรเจกต์นี้')).toBeVisible()
    answer = { status: 500, json: { error: 'INTERNAL' } }
    await page.goto(`/projects/${project.id}/all-work`)
    await expect(page.getByText('โหลดรายการงานไม่สำเร็จ')).toBeVisible()
    await shot(page, 'list-error')
    answer = null
    await page.getByRole('button', { name: 'ลองใหม่' }).click()
    await expect(page.getByText('ยังไม่มีงาน', { exact: true })).toBeVisible()
    await shot(page, 'list-empty')
  })

  test('keeps the desktop board and table at 768px and above', async ({ page }) => {
    await open(page, WORK, 'board', 1280)
    await expect(page.locator('[data-work-card]')).toHaveCount(4)
    await expect(page.locator('header[data-project-id]')).toBeVisible()
    await expect(page.getByTestId('board-summary')).toHaveCount(0)
    await page.goto(`/projects/${project.id}/all-work`)
    await expect(page.locator('main table')).toBeVisible()
    await page.setViewportSize({ width: 768, height: 900 })
    await expect(page.locator('main table')).toBeVisible()
    await page.setViewportSize({ width: 767, height: 900 })
    await expect(page.getByTestId('work-row').first()).toBeVisible()
    await expect(page.locator('main table')).toHaveCount(0)
  })
})
