// @req FR-038 — the member list keeps every Membership, says which ones give no
//   access, and offers no edit on them, on the desktop cards and below 768px.
// @req FR-062, FR-299
// @spec ADR-077 D2, ADR-125 D4, BR-033
// @tested tests/e2e/fr038-member-status.spec.js
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { test, expect } = require('@playwright/test')
const { PrismaClient } = require('@prisma/client')
const { e2eTarget } = require('./e2e-target')
const { loginAsOwner } = require('./e2e-auth')

const prisma = new PrismaClient({ datasources: { db: { url: e2eTarget().databaseUrl } } })
const suffix = randomUUID().slice(0, 6)
const STATES = [
  ['R', 'ถูกถอนสิทธิ์', 'OWNER', { status: 'REVOKED', revokedAt: new Date() }],
  ['S', 'ถูกระงับสิทธิ์', 'MEMBER', { status: 'SUSPENDED', suspendedAt: new Date() }],
  ['P', 'รอเปิดใช้สิทธิ์', 'MEMBER', { status: 'PENDING' }],
  ['E', 'สิทธิ์หมดอายุ', 'MEMBER', { status: 'ACTIVE', expiresAt: new Date(Date.now() - 86_400_000) }],
]
let active
let project
const people = {}

const shot = (page, name) => page.screenshot({
  fullPage: true,
  path: process.env.ZURI_E2E_SHOTS_DIR
    ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, `${name}.png`)
    : test.info().outputPath(`${name}.png`),
})

test.beforeAll(async () => {
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const business = await prisma.business.create({ data: { code: `E2E-S-${suffix}`, name: `ร้านสถานะ ${suffix}`, tenantId: tenant.id } })
  const grant = (personId, data) => prisma.membership.create({ data: { personId, tenantId: tenant.id, businessId: business.id, scopeType: 'BUSINESS', domainKeysJson: JSON.stringify(['commerce', 'customer']), ...data } })
  await grant(owner.id, { role: 'OWNER' })
  const person = (tag, displayName) => prisma.person.create({ data: { code: `E2E-S-${tag}-${suffix}`, displayName } })
  active = await person('A', `คุณใช้งาน ${suffix}`)
  await grant(active.id, { role: 'MEMBER' })
  for (const [tag, label, role, data] of STATES) {
    people[tag] = await person(tag, `คุณ${label} ${suffix}`)
    await grant(people[tag].id, { role, ...data })
  }
  const workspace = await prisma.workspace.create({ data: { code: `E2E-SW-${suffix}`, name: 'Status', scopeType: 'BUSINESS', tenantId: tenant.id, businessId: business.id } })
  project = await prisma.project.create({ data: { code: `E2E-SP-${suffix}`, name: `โปรเจกต์สถานะ ${suffix}`, workspaceId: workspace.id, businessId: business.id } })
})
test.afterAll(async () => { await prisma.$disconnect() })

async function openUsers(page, width, businessName = 'Business 01') {
  await page.setViewportSize({ width, height: 812 })
  await loginAsOwner(page)
  await page.getByRole('button', { name: `Open Business ${businessName}`, exact: true }).click()
  await expect(page).toHaveURL(/\/overview$/)
  await page.goto('/platform/users')
}

test('desktop cards name the state and offer no edit on a row that gives no access', async ({ page }) => {
  await openUsers(page, 1280)
  const cardFor = (person) => page.getByTestId('member-card').filter({ hasText: person.code })
  for (const [tag, label] of STATES) {
    const card = cardFor(people[tag])
    await expect(card.getByText(label, { exact: true })).toBeVisible()
    await expect(card).toContainText('แก้ไข')
    await expect(card.getByRole('button', { name: 'บันทึก' })).toHaveCount(0)
    await expect(card.getByRole('combobox')).toBeDisabled()
    for (const box of await card.getByRole('checkbox').all()) await expect(box).toBeDisabled()
    await expect(card).not.toContainText('ครอบคลุมทุกโดเมน')
  }
  // A revoked owner shows the two keys stored on the row, not every domain.
  await expect(cardFor(people.R).getByRole('checkbox', { checked: true })).toHaveCount(2)
  await expect(cardFor(active).getByRole('button', { name: 'บันทึก' })).toBeEnabled()
  await expect(cardFor(active).getByText('อ่านอย่างเดียว')).toHaveCount(0)
  // One revoked and one working row side by side, for the record.
  await cardFor(active).scrollIntoViewIfNeeded()
  await page.screenshot({
    path: process.env.ZURI_E2E_SHOTS_DIR
      ? path.resolve(process.env.ZURI_E2E_SHOTS_DIR, 'member-status-desktop.png')
      : test.info().outputPath('member-status-desktop.png'),
  })
})

test('phone rows, chips and sheet keep inactive rows apart from current access', async ({ page }) => {
  await openUsers(page, 375)
  const rowFor = (person) => page.getByTestId('member-row').filter({ hasText: person.code })
  const roster = await (await page.request.get('/api/platform/users')).json()
  const inForce = roster.filter((row) => row.accessState === 'ACTIVE')
  const owners = inForce.filter((row) => row.role === 'OWNER').length
  const chip = (name) => page.getByRole('button', { name, exact: true })
  await expect(chip(`ทั้งหมด ${roster.length}`)).toBeVisible()
  await expect(chip(`สมาชิก ${inForce.length - owners}`)).toBeVisible()
  await chip(`เจ้าของ ${owners}`).click()
  await expect(rowFor(people.R)).toHaveCount(0)
  await chip(`ไม่ได้ใช้งาน ${roster.length - inForce.length}`).click()
  await expect(rowFor(people.R)).toHaveCount(1)
  await expect(rowFor(active)).toHaveCount(0)
  await chip(`ทั้งหมด ${roster.length}`).click()
  await page.getByLabel('ค้นหาชื่อหรือรหัสบุคคล', { exact: true }).fill(suffix)
  await expect(page.getByTestId('member-row')).toHaveCount(STATES.length + 1)
  for (const [tag, label] of STATES) {
    await expect(rowFor(people[tag])).toContainText(label)
    await expect(rowFor(people[tag])).not.toContainText('ทุกโดเมน')
  }
  await shot(page, 'member-status-375')

  await page.getByRole('button', { name: `ดูสิทธิ์ของ ${people.R.displayName} (ถูกถอนสิทธิ์)`, exact: true }).click()
  const sheet = page.getByRole('dialog', { name: people.R.displayName })
  await expect(sheet).toContainText('สิทธิ์ตามรายการนี้ถูกถอนแล้ว')
  await expect(sheet).not.toContainText('โดเมนที่มองเห็น')
  await expect(sheet).not.toContainText('ครอบคลุมทุกโดเมน')
  await expect(sheet.locator('[role="switch"][aria-checked="true"]')).toHaveCount(2)
  for (const control of await sheet.getByRole('switch').all()) await expect(control).toBeDisabled()
  for (const control of await sheet.getByRole('radio').all()) await expect(control).toBeDisabled()
  await expect(sheet.getByRole('button', { name: 'บันทึกสิทธิ์' })).toHaveCount(0)
  await shot(page, 'member-status-375-sheet')
})

test('the project Team tab labels rows that give no access', async ({ page }) => {
  await openUsers(page, 1280, `ร้านสถานะ ${suffix}`)
  await page.goto(`/projects/${project.id}/team`)
  for (const [tag, label] of STATES) {
    await expect(page.getByText(label, { exact: true })).toBeVisible()
    await expect(page.getByRole('combobox', { name: `บทบาทของ ${people[tag].displayName}` })).toHaveCount(0)
    // A revoked grant has nothing left to revoke; the others can still be removed.
    await expect(page.getByRole('button', { name: `นำ ${people[tag].displayName} ออก` })).toHaveCount(tag === 'R' ? 0 : 1)
  }
  await expect(page.getByRole('combobox', { name: `บทบาทของ ${active.displayName}` })).toBeVisible()
  // The role picker must not squeeze the name out of an editable row.
  const nameWidth = async () => (await page.getByText(active.displayName, { exact: true }).boundingBox())?.width || 0
  expect(await nameWidth()).toBeGreaterThan(80)
  await shot(page, 'member-status-team')
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await nameWidth()).toBeGreaterThan(80)
  await expect(page.getByText('ถูกถอนสิทธิ์', { exact: true })).toBeVisible()
  await shot(page, 'member-status-team-375')
})
