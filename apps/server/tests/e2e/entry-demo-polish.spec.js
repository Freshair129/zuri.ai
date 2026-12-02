const { test, expect } = require('@playwright/test')
const { loginAsOwner } = require('./e2e-auth')

// @req FR-120 — signup validates in Thai without the browser's English tooltips.
// @req FR-066, FR-067, FR-122 — profile setup names what is missing, checks the
//   phone number, and the waiting room explains a refused invite in plain Thai.
// @req FR-104 — Login and the reset screen say how password reset works today.
// @req FR-046, FR-095 — logout-all asks for confirmation in the page, not in a native dialog.
// @req FR-044 — an unknown /api path answers with JSON, not the HTML 404 page.
// @spec ADR-015, ADR-027, BR-016
// @tested tests/e2e/entry-demo-polish.spec.js

const PASSWORD = 'e2e-polish-Passw0rd'
const addressFor = (testInfo, label) =>
  `${label}-${testInfo.workerIndex}-${testInfo.retry}-${Date.now()}@example.com`

const formAlert = (page) => page.locator('form').getByRole('alert')

async function signUp(page, email, name = 'วรรณภา ใจดี') {
  await page.goto('/signup')
  await page.getByLabel('ชื่อที่ใช้แสดง').fill(name)
  await page.getByLabel('อีเมล').fill(email)
  await page.getByLabel('รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)', { exact: true }).fill(PASSWORD)
  await page.getByLabel('ยืนยันรหัสผ่าน', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
  await expect(page).toHaveURL(/\/onboarding\/profile$/)
}

test.describe('tab titles', () => {
  for (const [path, title] of [
    ['/login', 'เข้าสู่ระบบ — Zuri'],
    ['/signup', 'สมัครสมาชิก — Zuri'],
    ['/reset-password', 'ตั้งรหัสผ่านใหม่ — Zuri'],
  ]) {
    test(`${path} has its own title`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveTitle(title)
    })
  }
})

test.describe('signup validation in Thai', () => {
  test('an empty submit is refused in Thai, with no native tooltip and no request', async ({ page }) => {
    let posted = 0
    await page.route('**/api/auth/signup', (route) => {
      posted += 1
      return route.continue()
    })
    await page.goto('/signup')
    // noValidate: the browser must not block the submit with its own English bubble.
    await expect(page.locator('form')).toHaveAttribute('novalidate', '')
    await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
    await expect(formAlert(page)).toHaveText('กรุณากรอกชื่อที่ใช้แสดง')
    expect(posted).toBe(0)
  })

  test('a short password is named in Thai before any request', async ({ page }, testInfo) => {
    await page.goto('/signup')
    await page.getByLabel('ชื่อที่ใช้แสดง').fill('ผู้ใช้ใหม่')
    await page.getByLabel('อีเมล').fill(addressFor(testInfo, 'short'))
    await page.getByLabel('รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)', { exact: true }).fill('abc')
    await page.getByLabel('ยืนยันรหัสผ่าน', { exact: true }).fill('abc')
    await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
    await expect(formAlert(page)).toContainText('สั้นเกินไป')
  })
})

test.describe('password reset explanation', () => {
  test('Login and the reset screen say how reset works today and link back', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByTestId('login-reset-note')).toContainText('ไม่ส่งอีเมลรีเซ็ตรหัสผ่าน')

    await page.goto('/reset-password')
    await expect(page.getByTestId('reset-how-it-works')).toContainText('ไม่มีการยืนยันอีเมลตอนสมัคร')
    await page.getByRole('link', { name: 'กลับไปหน้าเข้าสู่ระบบ' }).click()
    await expect(page).toHaveURL(/\/login$/)
  })
})

test.describe('profile setup and waiting room', () => {
  test('names what is missing, rejects a non-Thai number, and shows the grouped number afterwards', async ({ page }, testInfo) => {
    await signUp(page, addressFor(testInfo, 'profile'))

    // Names are suggested from the signup display name (no extra request).
    await expect(page.getByLabel('ชื่อ *', { exact: true })).toHaveValue('วรรณภา')
    await expect(page.getByLabel('นามสกุล *', { exact: true })).toHaveValue('ใจดี')

    const hint = page.getByTestId('profile-missing-hint')
    await expect(hint).toContainText('เบอร์โทรศัพท์')
    const submit = page.getByRole('button', { name: 'บันทึกโปรไฟล์', exact: true })
    // The button is no longer silently disabled.
    await expect(submit).toBeEnabled()

    let posted = 0
    await page.route('**/api/onboarding/profile', (route) => {
      posted += 1
      return route.continue()
    })

    await page.getByLabel('เบอร์โทรศัพท์ *', { exact: true }).fill('abc')
    await submit.click()
    await expect(page.getByText('เบอร์โทรศัพท์ไม่ถูกต้อง')).toBeVisible()
    expect(posted).toBe(0)
    await expect(page).toHaveURL(/\/onboarding\/profile$/)

    await page.getByLabel('เบอร์โทรศัพท์ *', { exact: true }).fill('+66 81 234 5678')
    await submit.click()
    await expect(page).toHaveURL(/\/waiting-room$/)
    await expect(page).toHaveTitle('ห้องรอคำเชิญ — Zuri')
    await expect(page.getByText('081-234-5678', { exact: true })).toBeVisible()
  })

  test('a wrong invite code is explained in Thai and the raw code is only in the collapsed note', async ({ page }, testInfo) => {
    await signUp(page, addressFor(testInfo, 'invite'))
    await page.getByLabel('นามสกุล *', { exact: true }).fill('ใจดี')
    await page.getByLabel('เบอร์โทรศัพท์ *', { exact: true }).fill('0812345678')
    await page.getByRole('button', { name: 'บันทึกโปรไฟล์', exact: true }).click()
    await expect(page).toHaveURL(/\/waiting-room$/)

    await page.getByLabel('รหัสเชิญ', { exact: true }).fill('not-a-real-invite')
    await page.getByRole('button', { name: 'ใช้รหัสเชิญ', exact: true }).click()

    const alert = page.getByRole('alert').filter({ hasText: 'ใช้รหัสเชิญไม่สำเร็จ' })
    await expect(alert).toContainText('รหัสเชิญนี้ใช้ไม่ได้')
    const details = alert.locator('details')
    await expect(details).toHaveJSProperty('open', false)
    // The code is in the DOM for support, but not visible until expanded.
    await expect(alert.getByText('INVALID_OR_EXPIRED_INVITE')).toBeHidden()
    await details.locator('summary').click()
    await expect(alert.getByText('INVALID_OR_EXPIRED_INVITE')).toBeVisible()
  })
})

test.describe('unknown /api path', () => {
  for (const method of ['get', 'post']) {
    test(`${method.toUpperCase()} /api/no-such-endpoint answers with JSON 404`, async ({ request }) => {
      const response = await request[method]('/api/no-such-endpoint')
      expect(response.status()).toBe(404)
      expect(response.headers()['content-type']).toContain('application/json')
      expect(await response.json()).toEqual({ error: 'Not found', code: 'NOT_FOUND' })
    })
  }

  test('a real route is not shadowed and an unknown page is still the HTML 404', async ({ request, page }) => {
    const real = await request.get('/api/auth/csrf')
    expect(real.status()).not.toBe(404)

    const response = await page.goto('/no-such-page')
    expect(response.status()).toBe(404)
    expect(response.headers()['content-type']).toContain('text/html')
    await expect(page.getByRole('heading', { name: 'ไม่พบหน้าที่ต้องการ' })).toBeVisible()
  })
})

test.describe('account profile page', () => {
  test('logout-all confirms in the page (no native dialog), hides internal codes and has its own title', async ({ page }) => {
    const dialogs = []
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message())
      return dialog.dismiss()
    })
    await loginAsOwner(page)
    await page.getByRole('button', { name: /^Open Business / }).first().click()
    await expect(page).toHaveURL(/\/overview$/)
    await page.goto('/profile')

    await expect(page).toHaveTitle('โปรไฟล์ของฉัน — Zuri')
    await expect(page.getByRole('heading', { name: 'โปรไฟล์ของฉัน' })).toBeVisible()
    const body = page.locator('main')
    await expect(body).not.toContainText(/PSN-/)
    await expect(body).not.toContainText('Resolved from the viewer gate')
    await expect(body).not.toContainText('Provider key')

    await page.getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์', exact: true }).click()
    const panel = page.getByRole('group', { name: /ต้องการออกจากระบบทุกอุปกรณ์หรือไม่/ })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('button', { name: 'ยืนยันออกจากระบบทุกอุปกรณ์' })).toBeVisible()

    // Cancelling leaves the person signed in and on the page.
    await panel.getByRole('button', { name: 'ยกเลิก' }).click()
    await expect(panel).toHaveCount(0)
    await expect(page).toHaveURL(/\/profile$/)
    expect(dialogs).toEqual([])
  })
})
