const { createHash } = require('node:crypto')
const path = require('node:path')
const { e2eTarget } = require('./e2e-target')
const { prepareOwnerLogin } = require('./owner-login-isolation.cjs')

// @req FR-046 — E2E uses an isolated credential and signed session, never an
// application-side authentication bypass.
// @spec ADR-017, SDD-024, SEC-008
// @tested tests/e2e/fr046-entry-contract.spec.js

const repositoryRoot = path.resolve(__dirname, '..', '..')
const fixtureSuffix = createHash('sha256').update(repositoryRoot).digest('hex')

// These defaults are test-only and are applied only to Playwright's isolated
// database/server. Production never reads either variable from this module.
const E2E_USERNAME = process.env.ZURI_E2E_USERNAME || 'owner@local'
const E2E_PASSWORD = process.env.ZURI_E2E_AUTH_PASSWORD || `e2e-only-${fixtureSuffix}`
const E2E_SESSION_SECRET = process.env.ZURI_E2E_SESSION_SECRET || `e2e-session-${fixtureSuffix}`

const E2E_PIN_PEPPER = `e2e-pin-pepper-${fixtureSuffix}`

// `remember` is an option here rather than something the caller ticks first,
// because this helper navigates to /login itself: a box checked before the call
// is wiped by that navigation, and the test then silently asserts the default.
async function loginAsOwner(page, { remember = false } = {}) {
  await page.goto('/login')
  const target = e2eTarget()
  if (new URL(page.url()).origin !== target.baseURL) throw new Error('E2E_LOGIN_TARGET_MISMATCH')
  await prepareOwnerLogin(page.request, E2E_USERNAME)
  await page.getByLabel('อีเมลหรือรหัสบัญชี').fill(E2E_USERNAME)
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill(E2E_PASSWORD)
  if (remember) await page.getByLabel('จดจำฉันไว้').check()
  const [response] = await Promise.all([
    page.waitForResponse((response) => response.url() === `${target.baseURL}/api/auth/login`
      && response.request().method() === 'POST'),
    page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click(),
  ])
  if (!response.ok()) throw new Error(`Owner login fixture failed: HTTP ${response.status()}`)
  await page.waitForURL('**/businesses')
}

async function loginRequest(request, options = {}) {
  await prepareOwnerLogin(request, E2E_USERNAME)
  return request.post(`${e2eTarget().baseURL}/api/auth/login`, {
    ...options,
    data: { username: E2E_USERNAME, password: E2E_PASSWORD },
  })
}

// @req FR-103 — read-only setup must preserve the authenticated context.
// @tested tests/unit/e2e-scope-transport.test.js
async function readScope(request) {
  // One native ECONNRESET reconnect for this GET only. HTTP failures and
  // repeated resets still fail; no write or assertion is retried.
  const response = await request.get('/api/scope', { maxRetries: 1 })
  if (!response.ok()) throw new Error(`Scope fixture failed: HTTP ${response.status()}`)
  return response.json()
}

module.exports = { E2E_USERNAME, E2E_PASSWORD, E2E_SESSION_SECRET, E2E_PIN_PEPPER, loginAsOwner, loginRequest, readScope }
