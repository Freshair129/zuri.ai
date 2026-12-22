// @req FR-299 — member list and permissions below 768px: summary rows, search and
//   role chips, a switch per domain, add member behind one button, Back, empty,
//   failure and no-permission states; desktop keeps its cards.
// @req FR-038, FR-062, FR-106
// @spec ADR-125 D4, D5, D6, SDD-035
// @tested tests/e2e/fr299-mobile-members.spec.js
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')
const { signUpBusinessActor, switchBusinessActor } = require('./e2e-business-actor')

const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
const ROSTER_URL = /\/api\/platform\/users$/
const suffix = randomUUID().slice(0, 6)
let business, member, membership, shared, candidate

const shot = (page, name) => page.screenshot({
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})

test.beforeAll(async () => {
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const home = await prisma.business.findUnique({ where: { code: 'BUS-001' } })
  business = await prisma.business.create({ data: { code: `E2E-M-${suffix}`, name: `ร้านทดสอบ ${suffix}`, tenantId: tenant.id } })
  const person = (tag, displayName) => prisma.person.create({ data: { code: `E2E-M-${tag}-${suffix}`, displayName } })
  const grant = (personId, data) => prisma.membership.create({ data: { personId, tenantId: tenant.id, scopeType: 'BUSINESS', role: 'MEMBER', status: 'ACTIVE', ...data } })
  await grant(owner.id, { businessId: business.id, role: 'OWNER' })
  member = await person('A', `คุณมะลิ ${suffix}`)
  membership = await grant(member.id, { businessId: business.id, domainKeysJson: JSON.stringify(['commerce', 'customer']) })
  shared = await person('T', `คุณข้าวหอม ${suffix}`)
  await grant(shared.id, { scopeType: 'TENANT' })
  // Related to the tenant through another Business, so it can be added here.
  candidate = await person('C', `คุณต้นกล้า ${suffix}`)
  await grant(candidate.id, { businessId: home.id })
})
test.afterAll(async () => { await prisma.$disconnect() })

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.querySelector('main'), ...document.querySelectorAll('[role="dialog"], [role="dialog"] .overflow-y-auto')]
    return Math.max(...boxes.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth))
  })
  expect(overflow).toBeLessThanOrEqual(1)
}

async function openUsers(page, width = 375) {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: 'Open Business Business 01', exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/platform/users')
}

const rowFor = (page, person) => page.getByTestId('member-row').filter({ hasText: person.code })
const search = (page) => page.getByLabel('ค้นหาชื่อหรือรหัสบุคคล', { exact: true })
const level = (page) => page.evaluate(() => window.history.state?.zuriLayer || 0)

test.describe('FR-299 mobile members', () => {
  test('lists summary rows and keeps a tenant-wide row read-only', async ({ page }) => {
    await openUsers(page)
    await expect(rowFor(page, member)).toContainText('สมาชิก')
    await expect(page.locator('main input[type="checkbox"]')).toHaveCount(0)
    const roster = await (await page.request.get('/api/platform/users')).json()
    // Only rows in force count as owners (FR-038).
    const owners = roster.filter((row) => row.role === 'OWNER' && row.accessState === 'ACTIVE').length
    await expect(page.getByRole('button', { name: `ทั้งหมด ${roster.length}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: `เจ้าของ ${owners}`, exact: true }).click()
    await expect(rowFor(page, member)).toHaveCount(0)
    await page.getByRole('button', { name: `ทั้งหมด ${roster.length}`, exact: true }).click()
    await expect(search(page)).toHaveCSS('font-size', '16px')
    expect((await search(page).boundingBox()).height).toBe(48)
    await search(page).fill(suffix)
    // The member, the tenant-wide row and the candidate (in another owned Business).
    await expect(page.getByTestId('member-row')).toHaveCount(3)
    await expect(rowFor(page, shared)).toContainText('สมาชิกระดับองค์กร')
    await expect(rowFor(page, shared)).toContainText('อ่านอย่างเดียว')
    await expectNoSidewaysScroll(page)
    await shot(page, 'members-list')

    await page.getByRole('button', { name: `ดูสิทธิ์ของ ${shared.displayName}`, exact: true }).click()
    const sheet = page.getByRole('dialog', { name: shared.displayName })
    await expect(sheet).toContainText('ต้องจัดการนอกหน้านี้')
    for (const control of await sheet.getByRole('switch').all()) await expect(control).toBeDisabled()
    await expect(sheet.getByRole('radio', { name: 'เจ้าของ' })).toBeDisabled()
    await expect(sheet.getByRole('button', { name: 'บันทึกสิทธิ์' })).toHaveCount(0)
    await shot(page, 'members-readonly')
  })

  test('saves permissions from the sheet, keeps the choice when the save fails, and closes on Back', async ({ page }) => {
    await openUsers(page)
    await search(page).fill(member.code)
    const openButton = page.getByRole('button', { name: `แก้ไขสิทธิ์ของ ${member.displayName}`, exact: true })
    await openButton.click()
    const sheet = page.getByRole('dialog', { name: member.displayName })
    await expect.poll(() => level(page)).toBe(1)
    await expect(sheet.locator('[role="switch"][aria-checked="true"]')).toHaveCount(2)
    const off = sheet.locator('[role="switch"][aria-checked="false"]').first()
    const label = await off.getAttribute('aria-label')
    await off.click()
    const toggled = sheet.getByRole('switch', { name: label, exact: true })
    await expect(toggled).toHaveAttribute('aria-checked', 'true')
    expect((await toggled.boundingBox()).height).toBeGreaterThanOrEqual(52)

    await page.route(ROSTER_URL, (route) => route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, json: { error: 'บันทึกไม่ได้ในขณะนี้' } })
      : route.fallback())
    await sheet.getByRole('button', { name: 'บันทึกสิทธิ์' }).click()
    await expect(sheet.getByRole('alert')).toContainText('บันทึกไม่ได้ในขณะนี้')
    await expect(toggled).toHaveAttribute('aria-checked', 'true')
    await shot(page, 'members-save-failed')
    // Back closes the sheet only, and the unsaved choice and refusal survive.
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(page).toHaveURL(/\/platform\/users$/)
    await expect(rowFor(page, member)).toContainText('บันทึกไม่สำเร็จ')
    await openButton.click()
    await expect(toggled).toHaveAttribute('aria-checked', 'true')

    await page.unroute(ROSTER_URL)
    const request = page.waitForRequest((r) => r.method() === 'PATCH' && ROSTER_URL.test(r.url()))
    await sheet.getByRole('button', { name: 'บันทึกสิทธิ์' }).click()
    const body = (await request).postDataJSON()
    expect(Object.keys(body).sort()).toEqual(['domainKeys', 'membershipId', 'role'])
    expect(body).toMatchObject({ membershipId: membership.id, role: 'MEMBER' })
    expect(body.domainKeys).toHaveLength(3)
    await expect(sheet.getByRole('status')).toContainText('บันทึกสิทธิ์แล้ว')
    await shot(page, 'members-sheet-saved')
    const stored = await prisma.membership.findUnique({ where: { id: membership.id } })
    expect(JSON.parse(stored.domainKeysJson)).toHaveLength(3)

    await sheet.getByRole('radio', { name: 'เจ้าของ' }).click()
    for (const control of await sheet.getByRole('switch').all()) {
      await expect(control).toHaveAttribute('aria-checked', 'true')
      await expect(control).toBeDisabled()
    }
    await expectNoSidewaysScroll(page)
    await shot(page, 'members-sheet-owner')
    await sheet.getByRole('button', { name: 'ปิด', exact: true }).click()
    await expect.poll(() => level(page)).toBe(0)
  })

  test('adds a member from the floating button and keeps typed data when refused', async ({ page }) => {
    await openUsers(page)
    const fab = page.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true })
    await fab.click()
    const screen = page.getByRole('dialog', { name: 'เพิ่มสมาชิก' })
    const identifier = screen.getByLabel('รหัสบุคคลหรืออีเมล', { exact: true })
    await expect(identifier).toHaveCSS('font-size', '16px')
    expect((await identifier.boundingBox()).height).toBe(48)
    await screen.getByLabel('ธุรกิจที่จะเพิ่มสมาชิก').selectOption(business.id)
    await screen.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true }).click()
    await expect(screen.getByRole('alert')).toContainText('กรอกรหัสบุคคล')
    await identifier.fill('nobody@example.test')
    await screen.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true }).click()
    await expect(screen.getByRole('alert')).toContainText('ไม่พบบุคคลที่ตรงกับรหัสหรืออีเมลนี้')
    await expect(identifier).toHaveValue('nobody@example.test')
    await expectNoSidewaysScroll(page)
    await shot(page, 'members-add-refused')
    await page.goBack()
    await expect(screen).toHaveCount(0)
    await expect(page).toHaveURL(/\/platform\/users$/)
    await fab.click()
    await expect(identifier).toHaveValue('nobody@example.test')

    await identifier.fill(candidate.code)
    await screen.getByRole('switch').first().click()
    await screen.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true }).click()
    await expect(screen).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText(`(${candidate.code}) เข้า ${business.name} แล้ว`)
    await expect.poll(() => level(page)).toBe(0)
    expect(await prisma.membership.count({ where: { personId: candidate.id, businessId: business.id, role: 'MEMBER' } })).toBe(1)
    await shot(page, 'members-added')
  })

  test('keeps the minted API key in the page only, and revokes behind the same confirmation', async ({ page }) => {
    // Keys belong to a tenant-wide owner (FR-106); the seeded owner is not one.
    const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
    const grant = await prisma.membership.create({ data: { personId: owner.id, tenantId: business.tenantId, scopeType: 'TENANT', role: 'OWNER', status: 'ACTIVE' } })
    await openUsers(page)
    const toggle = page.getByRole('button', { name: 'คีย์ Enterprise API', exact: true })
    await toggle.click()
    const label = `phone-${suffix}`
    await page.getByLabel('ชื่อกำกับคีย์', { exact: true }).fill(label)
    await expectNoSidewaysScroll(page)
    await page.getByRole('button', { name: 'สร้างคีย์' }).click()
    const secret = page.locator('main code')
    await expect(secret).toBeVisible()
    const key = await secret.textContent()
    const leaked = await page.evaluate((value) => [location.href, JSON.stringify(window.history.state), JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie].some((text) => String(text).includes(value)), key)
    expect(leaked).toBe(false)
    await expectNoSidewaysScroll(page)
    // Folding the section is not leaving the page: the one-time key is still there.
    await toggle.click()
    await expect(secret).toBeHidden()
    await toggle.click()
    await expect(secret).toHaveText(key)

    let asked = ''
    page.once('dialog', (dialog) => { asked = dialog.message(); dialog.accept() })
    await page.getByRole('button', { name: 'เพิกถอน', exact: true }).last().click()
    await expect.poll(() => asked).toContain('เพิกถอนคีย์')
    await page.reload()
    await toggle.click()
    await expect(page.getByText(label, { exact: true })).toBeVisible()
    await expect(page.locator('main code')).toHaveCount(0)
    await prisma.membership.delete({ where: { id: grant.id } })
  })

  test('shows access history read-only and stays within the screen', async ({ page }) => {
    await openUsers(page)
    await page.getByRole('button', { name: 'ประวัติการเข้าถึง', exact: true }).click()
    await page.getByLabel('ธุรกิจที่จะดูประวัติการเข้าถึง').selectOption(business.id)
    await expect(page.getByText('ผู้มีสิทธิ์เข้าถึงในปัจจุบัน')).toBeVisible()
    await expectNoSidewaysScroll(page)
  })

  test('shows the empty, load-failure and no-permission states', async ({ page }) => {
    let answer = { status: 200, json: [] }
    await page.route(ROSTER_URL, (route) => route.fulfill(answer))
    await openUsers(page)
    await expect(page.getByText('ยังไม่มีสมาชิก', { exact: true })).toBeVisible()
    await shot(page, 'members-empty')

    answer = { status: 500, json: { error: 'INTERNAL' } }
    await page.reload()
    await expect(page.getByText('โหลดรายชื่อสมาชิกไม่สำเร็จ')).toBeVisible()
    await shot(page, 'members-load-failed')
    answer = { status: 200, json: [] }
    await page.getByRole('button', { name: 'ลองใหม่' }).click()
    await expect(page.getByText('ยังไม่มีสมาชิก', { exact: true })).toBeVisible()

    // A real member, refused by the server.
    await page.unroute(ROSTER_URL)
    const actor = await signUpBusinessActor(page.request, business.id)
    await prisma.membership.updateMany({ where: { personId: actor.id }, data: { role: 'MEMBER', domainKeysJson: JSON.stringify(['platform']) } })
    await switchBusinessActor(page, actor)
    await page.goto('/businesses')
    await page.getByRole('button', { name: `Open Business ${business.name}`, exact: true }).click()
    await expect(page).toHaveURL(/\/overview$/)
    await page.goto('/platform/users')
    await expect(page.getByText('คุณยังไม่มีสิทธิ์ดูผู้ใช้และสิทธิ์')).toBeVisible()
    await expect(page.getByTestId('member-row')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'เพิ่มสมาชิก' })).toHaveCount(0)
    await shot(page, 'members-no-permission')
  })

  test('keeps the desktop cards at 768px and above', async ({ page }) => {
    await openUsers(page, 1280)
    await expect(page.getByRole('heading', { name: 'ผู้ใช้และสิทธิ์' })).toBeVisible()
    await expect(page.locator('main input[type="checkbox"]').first()).toBeVisible()
    await expect(page.getByTestId('member-row')).toHaveCount(0)
    await page.setViewportSize({ width: 768, height: 900 })
    await expect(page.getByTestId('member-row')).toHaveCount(0)
    await page.setViewportSize({ width: 767, height: 900 })
    await expect(page.getByTestId('member-row').first()).toBeVisible()
    await expect(page.locator('main input[type="checkbox"]')).toHaveCount(0)
  })
})
