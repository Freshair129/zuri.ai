// @req FR-301 — every write route refuses a locked counter and a PIN Session,
// apart from the short allowlist the screen lock itself needs.
// @spec SDD-115, ADR-127; SEC-018
// @tested tests/integration/pos-screen-lock-route-matrix.test.js
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { AUTH_SESSION_COOKIE, generateSessionToken, persistSession } from '@/modules/identity/auth-service'
import { createBusiness, createPortfolio, createTenant } from '../factories/scope'

process.env.ZURI_SESSION_SECRET = 's'.repeat(40)
process.env.PUBLIC_BASE_URL = 'http://localhost'

const METHODS = ['POST', 'PUT', 'PATCH', 'DELETE']
// Public routes that ignore any session cookie.
const PUBLIC = ['POST auth/webauthn/login/options']
// What each restricted session may still do; nothing else may succeed.
const EXPECTED = {
  locked: ['POST auth/logout', 'POST auth/pos-lock/lock', ...PUBLIC],
  pin: ['POST auth/logout', 'POST auth/pos-lock/heartbeat', 'POST auth/pos-lock/lock', ...PUBLIC],
}

const root = path.resolve('src/app/api')
const routes = readdirSync(root, { recursive: true })
  .map((file) => String(file).replaceAll('\\', '/'))
  .filter((file) => file.endsWith('/route.js'))
  .sort()
const modules = import.meta.glob('/src/app/api/**/route.js')

let cookie
beforeAll(async () => {
  const portfolio = await createPortfolio({ code: 'PF-MATRIX', name: 'Matrix' })
  const tenant = await createTenant({ portfolioId: portfolio.id, code: 'TNT-MATRIX', name: 'Matrix' })
  const business = await createBusiness({ tenantId: tenant.id, code: 'BUS-MATRIX', name: 'Matrix' })
  const person = await prisma.person.create({ data: { code: 'PER-MATRIX', displayName: 'Matrix Owner' } })
  await prisma.membership.create({ data: { personId: person.id, tenantId: tenant.id, businessId: business.id, role: 'OWNER', status: 'ACTIVE' } })
  await prisma.platformGrant.create({ data: { personId: person.id, capability: 'OPERATOR', status: 'ACTIVE' } })
  const make = async (assurance, data) => {
    const sessionId = randomUUID()
    const token = generateSessionToken(person.id, { sessionId })
    await persistSession({ token, sessionId, personId: person.id, assurance, counter: data })
    return token
  }
  const counter = () => ({ counterBusinessId: business.id, counterIdleSeconds: 60, counterActivityAt: new Date(), counterAnchorPersonId: person.id })
  // A fresh session for every call: logout routes revoke the one they are given.
  cookie = {
    locked: () => make('PASSWORD', { ...counter(), lockedAt: new Date() }),
    pin: () => make('PIN', counter()),
  }
})

/** Services that write must never be reached; a refusal is 401, 403 or 423. */
async function attempt(file, method, cookie) {
  const handler = (await modules[`/src/app/api/${file}`]())[method]
  const url = `http://localhost/api/${file.replace(/\/route\.js$/, '')}`
  const request = new Request(url, {
    method,
    headers: { cookie: `${AUTH_SESSION_COOKIE}=${cookie}`, origin: 'http://localhost', 'content-type': 'application/json' },
    body: '{}',
  })
  const params = Object.fromEntries([...file.matchAll(/\[+(?:\.\.\.)?([^\]]+)\]+/g)].map((match) => [match[1], 'none']))
  const response = await handler(request, { params })
  return response.status
}

describe('write route matrix', () => {
  it.each(['locked', 'pin'])('no write route accepts a %s session', async (kind) => {
    const statuses = {}
    for (const file of routes) {
      for (const method of METHODS) {
        const name = `${method} ${file.replace(/\/route\.js$/, '')}`
        if (!(await modules[`/src/app/api/${file}`]())[method]) continue
        let status
        try {
          status = await attempt(file, method, await cookie[kind]())
        } catch (error) {
          status = `threw ${error.message}`
        }
        if (status != null) statuses[name] = status
      }
    }
    expect(Object.keys(statuses).length).toBeGreaterThan(100)
    const accepted = Object.entries(statuses)
      .filter(([, status]) => !(status >= 400 || String(status).startsWith('threw')))
      .map(([name]) => name)
    expect(accepted.sort()).toEqual([...EXPECTED[kind]].sort())
    if (kind === 'pin') expect(statuses['POST commerce/pos/checkout']).toBe(409)
    else expect(statuses['POST commerce/pos/checkout']).toBe(423)
  }, 120_000)
})
