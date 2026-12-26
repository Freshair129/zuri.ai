const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

// @req FR-311, FR-312, FR-313, FR-314 — build a plan in edit mode, publish it,
// seat and clear a table and assign a shift, at tablet and desktop sizes.
// @spec ADR-131
// @tested tests/e2e/fr311-restaurant-floor.spec.js
const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
test.afterAll(async () => prisma.$disconnect())

const el = (key, type, label, x, y, w, h, extra = {}) => ({
  key, floorKey: 'f1', layerKey: { TABLE: 'furniture', ZONE: 'zones', ROOM: 'zones', DOOR: 'doors' }[type] ?? 'structure',
  type, label, x, y, w, h, rotation: 0, style: {}, resourceId: null, ...extra,
})
const table = (key, label, x, y, parentKey, seats = 4, w = 90, h = 80) => el(key, 'TABLE', label, x, y, w, h, { style: { seats, parentKey } })

async function seed() {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const business = await prisma.business.create({ data: { code: `RS-${tag}`, name: `Floor fixture ${tag}`, tenantId: tenant.id, capabilitiesJson: '{"tableService":true}' } })
  await prisma.membership.create({ data: { personId: owner.id, tenantId: tenant.id, businessId: business.id, role: 'OWNER', status: 'ACTIVE' } })
  const branch = await prisma.branch.create({ data: { tenantId: tenant.id, businessId: business.id, code: `BR-${tag}`, name: 'สาขาตัวอย่าง' } })
  for (const [i, name] of ['มะลิ', 'ก้อง'].entries()) {
    const person = await prisma.person.create({ data: { code: `PER-RS${i}-${tag}`, displayName: name } })
    await prisma.employment.create({ data: { personId: person.id, tenantId: tenant.id, businessId: business.id, branchId: branch.id, status: 'ACTIVE' } })
  }
  return { business, branch, tenantId: tenant.id }
}

async function enter(page, business) {
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${business.name}`, exact: true }).filter({ hasText: business.code }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/restaurant/floor')
  await expect(page.getByTestId('floor-console')).toBeVisible()
}

const post = (page, path, body, method = 'POST') => page.evaluate(async ([url, verb, data]) => {
  const response = await fetch(url, { method: verb, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  return { status: response.status, body: await response.json() }
}, [path, method, body])

const demoElements = [
  el('w1', 'WALL', '', 800, 8, 1600, 15), el('w2', 'WALL', '', 800, 992, 1600, 15),
  el('w3', 'WALL', '', 8, 500, 1000, 15, { rotation: 90 }), el('w4', 'WALL', '', 1592, 500, 1000, 15, { rotation: 90 }),
  el('d1', 'DOOR', '', 420, 992, 160, 15),
  el('zin', 'ZONE', 'ในร้าน', 420, 420, 720, 700),
  el('zout', 'ZONE', 'ระเบียง', 1200, 300, 640, 460),
  el('vip', 'ROOM', 'ห้อง VIP', 1200, 760, 520, 360, { style: { parentKey: null } }),
  table('a1', 'A1', 200, 220, 'zin', 2, 70, 70), table('a2', 'A2', 420, 220, 'zin'), table('a3', 'A3', 640, 220, 'zin'),
  table('a4', 'A4', 250, 460, 'zin', 6, 190, 90), table('a5', 'A5', 560, 460, 'zin'),
  table('b1', 'B1', 1060, 220, 'zout'), table('b2', 'B2', 1320, 220, 'zout'),
  table('v1', 'V1', 1200, 780, 'vip', 8, 230, 100),
  el('bar', 'BAR', 'เคาน์เตอร์', 300, 760, 300, 70), el('pl', 'PLANT', '', 760, 900, 50, 50),
]

for (const [name, width, height] of [['tablet', 1024, 768], ['desktop', 1440, 900]]) {
  test(`runs the floor: publish, seat, clear and assign staff (${name})`, async ({ page }) => {
    test.setTimeout(240000)
    await page.setViewportSize({ width, height })
    const { business, branch, tenantId } = await seed()
    await enter(page, business)
    const shot = (label) => page.screenshot({ path: `test-results/fr311-${name}-${label}.png` })

    // Edit mode: place a table by tapping the palette and then the plan.
    await page.getByRole('button', { name: 'สร้างผังร้าน', exact: true }).click()
    await expect(page.getByTestId('floor-console')).toHaveAttribute('data-mode', 'edit')
    await page.getByRole('button', { name: 'โต๊ะ 4 ที่', exact: true }).click()
    await page.getByRole('group', { name: 'ผังร้าน' }).click({ position: { x: 200, y: 160 } })
    await expect(page.getByRole('heading', { name: 'โต๊ะ T1' })).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await page.getByRole('button', { name: 'ย้อนกลับ', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'บันทึกร่างแล้ว' })).toBeVisible()

    // The rest of the demo plan goes through the same draft API.
    const scope = { businessId: business.id, branchId: branch.id }
    const current = await page.evaluate(async (query) => (await fetch(`/api/restaurant/floor-plan?${query}`)).json(), new URLSearchParams(scope).toString())
    const doc = { ...current.draft.doc, elements: demoElements }
    expect((await post(page, '/api/restaurant/floor-plan/draft', { ...scope, version: current.draft.version, doc }, 'PUT')).status).toBe(200)
    await page.reload()
    await page.getByRole('button', { name: 'สร้างผังร้าน', exact: true }).click()
    await expect(page.getByRole('button', { name: /^โต๊ะ A4/ })).toBeVisible()
    await shot('edit')
    await page.getByRole('button', { name: /^โต๊ะ A4/ }).click()
    await expect(page.getByRole('heading', { name: 'โต๊ะ A4' })).toBeVisible()
    await shot('edit-selected')
    await page.getByRole('button', { name: 'เผยแพร่ผัง', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'เผยแพร่', exact: true }).click()
    await expect(page.getByTestId('floor-console')).toHaveAttribute('data-mode', 'live')

    // A booking later today and a queue ticket, as other screens would make them.
    const a2 = await prisma.bookableResource.findFirst({ where: { businessId: business.id, code: 'A2' } })
    const start = new Date(Date.now() + 45 * 60000)
    const end = new Date(+start + 90 * 60000)
    const base = { tenantId, businessId: business.id, branchId: branch.id }
    const reservation = await prisma.reservation.create({ data: { ...base, code: `R-${Date.now()}`, contactName: 'คุณตัวอย่าง', partySize: 3, startAt: start, endAt: end, status: 'CONFIRMED' } })
    await prisma.resourceAllocation.create({ data: { ...base, resourceId: a2.id, holderType: 'RESERVATION', holderId: reservation.id, startAt: start, endAt: end } })
    await page.reload()
    await expect(page.getByTestId('floor-console')).toBeVisible()

    await page.getByRole('button', { name: /^โต๊ะ A1 .*ว่าง/ }).click()
    await page.getByRole('button', { name: /^เปิดโต๊ะ 2 คน/ }).click()
    await expect(page.getByTestId('table-state')).toContainText('มีลูกค้า')
    await shot('busy')

    await page.getByRole('button', { name: /^โซน ในร้าน/ }).click({ position: { x: 20, y: 20 } })
    await page.getByText('มอบหมายพนักงาน').click()
    await page.getByLabel('เริ่ม').fill('00:00')
    await page.getByLabel('ถึง').fill('23:59')
    await page.getByLabel('พนักงาน', { exact: true }).selectOption({ label: 'มะลิ' })
    await page.getByRole('button', { name: 'มอบหมาย', exact: true }).click()
    await expect(page.getByTestId('on-duty')).toContainText('มะลิ')
    await expect(page.getByTestId('staff-pin').first()).toContainText('มะลิ')
    await shot('staff')

    // Keyboard: find a table, move to it and let the party leave.
    await page.getByLabel('หาโต๊ะ').fill('a1')
    await page.getByLabel('หาโต๊ะ').press('Enter')
    await expect(page.getByTestId('on-duty')).toContainText('มะลิ (ตามในร้าน)')
    await page.getByRole('button', { name: 'ลูกค้าลุกแล้ว', exact: true }).click()
    await expect(page.getByTestId('table-state')).toContainText('รอเก็บโต๊ะ')
    await page.getByRole('button', { name: 'เก็บโต๊ะเสร็จ', exact: true }).click()
    await expect(page.getByTestId('table-state')).toContainText('ว่าง')
    await page.keyboard.press('Escape')
    await shot('live')

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
}
