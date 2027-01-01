// @req FR-301 — POS screen lock end to end at the server: arming, idle lock,
// PIN unlock and its limits, the restricted PIN session, PIN authority, the
// revocation cascades and the checkout actor.
// @spec SDD-115, ADR-127; SEC-018; BR-001
// @tested tests/integration/pos-screen-lock.test.js
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { ROLE_INVENTORY_MANAGER, ROLE_SALES_REP } from '@/modules/identity/rbac'
import {
  AUTH_SESSION_COOKIE, authenticateUser, generateSessionToken, hashPassword, mintPasswordReset, persistSession, resetPassword, revokeAllSessions,
} from '@/modules/identity/auth-service'
import { createSessionPort } from '@/modules/identity/session-port'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { elevateSession } from '@/modules/identity/session-assurance'
import { setStaffPin } from '@/modules/identity/pos-lock-service'
import { erasePrincipal } from '@/modules/identity/erase-principal'
import { revokeMembership, suspendMembership } from '@/modules/identity/membership-lifecycle-service'
import { grantBusinessMembership } from '@/modules/identity/membership-grant-service'
import { updateUserPermissions } from '@/modules/identity/profile-permission-service'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import * as statusRoute from '@/app/api/auth/pos-lock/status/route'
import * as heartbeatRoute from '@/app/api/auth/pos-lock/heartbeat/route'
import * as lockRoute from '@/app/api/auth/pos-lock/lock/route'
import * as unlockRoute from '@/app/api/auth/pos-lock/unlock/route'
import * as settingsRoute from '@/app/api/auth/pos-lock/settings/route'
import * as pinsRoute from '@/app/api/auth/pos-lock/pins/route'
import * as catalogueRoute from '@/app/api/commerce/pos/catalogue/route'
import * as checkoutRoute from '@/app/api/commerce/pos/checkout/route'
import * as ordersRoute from '@/app/api/commerce/orders/route'
import * as viewerRoute from '@/app/api/viewer/route'
import * as scopeRoute from '@/app/api/scope/route'
import * as logoutRoute from '@/app/api/auth/logout/route'
import { createCategory, createProduct, createProductMaster } from '@/modules/inventory/application/inventory-catalog-service'
import { createLocation } from '@/modules/inventory/application/warehouse-location-service'
import { recordMovement } from '@/modules/inventory/application/inventory-stock-service'
import { makeViewer } from '../factories/viewer'

process.env.ZURI_SESSION_SECRET = 's'.repeat(40)
process.env.ZURI_PIN_PEPPER = 'e'.repeat(40)

const PASSWORD = 'correct-horse-battery'
const PINS = { owner: '5820', somchai: '4829', namfon: '739105' }
let tenant, business, otherBusiness, branch, warehouse, product, people, sequence = 0

const tag = () => `${Date.now().toString(36)}-${(sequence += 1)}`

async function person(name, { role = 'MEMBER', roles = [ROLE_SALES_REP, ROLE_INVENTORY_MANAGER], businessId = business.id, domains = ['commerce', 'inventory', 'projects'] } = {}) {
  const code = `PER-LOCK-${tag()}`
  const row = await prisma.person.create({ data: { code, displayName: name, email: `${code.toLowerCase()}@example.test`, credential: { create: { passwordHash: hashPassword(PASSWORD) } } } })
  await prisma.membership.create({ data: { personId: row.id, tenantId: tenant.id, businessId, role, status: 'ACTIVE', domainKeysJson: JSON.stringify(domains) } })
  for (const roleKey of role === 'OWNER' ? [] : roles) {
    await prisma.roleBinding.create({ data: { personId: row.id, tenantId: tenant.id, businessId, roleKey, scopeType: 'BUSINESS', status: 'ACTIVE' } })
  }
  return row
}

const request = (cookie, { url = '/api/x', method = 'GET', body } = {}) => new Request(`http://localhost${url}`, {
  method,
  headers: { ...(cookie ? { cookie: `${AUTH_SESSION_COOKIE}=${cookie}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
})
const call = async (handler, cookie, options) => {
  const response = await handler(request(cookie, options), { params: options?.params })
  const data = await response.json().catch(() => ({}))
  const set = response.headers.get('set-cookie') || ''
  return { status: response.status, data, cookie: new RegExp(`${AUTH_SESSION_COOKIE}=([^;]*)`).exec(set)?.[1], set }
}

async function login(who) {
  const result = await authenticateUser({ username: who.email, password: PASSWORD })
  expect(result.success).toBe(true)
  return { cookie: result.token, sessionId: result.sessionId }
}
const sessionRow = (id) => prisma.session.findUnique({ where: { id } })
const patchSession = (id, data) => prisma.session.update({ where: { id }, data })
const ago = (seconds) => new Date(Date.now() - seconds * 1000)

const saveSetting = (cookie, over = {}) => call(settingsRoute.PUT, cookie, { method: 'PUT', body: { businessId: business.id, enabled: true, idleSeconds: 60, lockAfterSale: false, ...over } })
const setPin = (cookie, target, pin, extra = {}) => call(pinsRoute.PUT, cookie, { method: 'PUT', body: { businessId: business.id, personId: target.id, pin, ...extra } })
const catalogue = (cookie) => call(catalogueRoute.GET, cookie, { url: `/api/commerce/pos/catalogue?businessId=${business.id}` })
const status = (cookie) => call(statusRoute.GET, cookie, { url: '/api/auth/pos-lock/status' })
const lock = (cookie) => call(lockRoute.POST, cookie, { method: 'POST' })
const unlock = (cookie, who, pin) => call(unlockRoute.POST, cookie, { method: 'POST', body: { personId: who.id, pin } })

/** A password session of `who` that the counter has armed and then locked. */
async function lockedCounter(who = people.owner) {
  const session = await login(who)
  expect((await catalogue(session.cookie)).status).toBe(200)
  expect((await lock(session.cookie)).status).toBe(200)
  return session
}
/** A PIN session for `who`, unlocked from an owner's locked counter. */
async function pinSession(who = people.somchai, pin = PINS.somchai, anchor = people.owner) {
  const counter = await lockedCounter(anchor)
  const opened = await unlock(counter.cookie, who, pin)
  expect(opened.status).toBe(200)
  const row = await prisma.session.findFirst({ where: { personId: who.id, assurance: 'PIN', status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } })
  return { cookie: opened.cookie, sessionId: row.id, counter }
}

beforeAll(async () => {
  const portfolio = await createPortfolio({ code: 'PF-LOCK', name: 'Lock Group' })
  tenant = await createTenant({ portfolioId: portfolio.id, code: 'TNT-LOCK', name: 'Lock Tenant' })
  business = await createBusiness({ tenantId: tenant.id, code: 'BUS-LOCK', name: 'Lock Shop' })
  otherBusiness = await createBusiness({ tenantId: tenant.id, code: 'BUS-LOCK-OTHER', name: 'Other Shop' })
  branch = await createBranch({ tenantId: tenant.id, businessId: business.id, code: 'BR-LOCK', name: 'Main' })
  people = { owner: await person('Kitti', { role: 'OWNER' }) }
  people.somchai = await person('Somchai')
  people.namfon = await person('Namfon')
  const viewer = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id], visibleDomains: ['commerce', 'inventory'], principal: { id: people.owner.id, code: people.owner.code, displayName: 'Kitti' } })
  const category = await createCategory({ businessId: business.id, code: 'lock-goods', nameTh: 'Goods', nameEn: 'Goods' }, { viewer })
  const master = await createProductMaster({ businessId: business.id, code: 'PM-LOCK', categoryId: category.id, nameTh: 'Item', nameEn: 'Item' }, { viewer })
  product = await createProduct({ businessId: business.id, code: 'SKU-LOCK', productMasterId: master.id, name: 'Item' }, { viewer })
  warehouse = await createLocation({ businessId: business.id, code: 'LOC-LOCK', name: 'Stock', type: 'TH_FINISHED_GOODS' }, { viewer })
  await recordMovement({ businessId: business.id, productId: product.id, kind: 'RECEIPT', quantity: 100, targetLocationId: warehouse.id, reference: 'FIXTURE:LOCK' }, { viewer })
})

beforeEach(async () => {
  await prisma.session.deleteMany({ where: { personId: { in: Object.values(people).map((p) => p.id) } } })
  await prisma.staffPosPin.deleteMany({})
  await prisma.counterLockSetting.deleteMany({})
  await prisma.rateLimitBucket.deleteMany({})
  const owner = await login(people.owner)
  expect((await saveSetting(owner.cookie)).status).toBe(200)
  expect((await setPin(owner.cookie, people.owner, PINS.owner, { currentPassword: PASSWORD })).status).toBe(200)
  expect((await setPin(owner.cookie, people.somchai, PINS.somchai)).status).toBe(200)
  expect((await setPin(owner.cookie, people.namfon, PINS.namfon)).status).toBe(200)
})

describe('arming and the server-side lock', () => {
  it('arms only a Business with the lock on, and records who signed in', async () => {
    const session = await login(people.somchai)
    await prisma.counterLockSetting.deleteMany({})
    await catalogue(session.cookie)
    expect((await sessionRow(session.sessionId)).counterBusinessId).toBeNull()
    expect((await status(session.cookie)).data).toMatchObject({ armed: false })
    await prisma.counterLockSetting.create({ data: { businessId: business.id, enabled: true, idleSeconds: 120, updatedByPersonId: people.owner.id } })
    await catalogue(session.cookie)
    expect(await sessionRow(session.sessionId)).toMatchObject({ counterBusinessId: business.id, counterIdleSeconds: 120, counterAnchorPersonId: people.somchai.id, lockedAt: null })
    expect((await status(session.cookie)).data).toMatchObject({ armed: true, locked: false, idleSeconds: 120, lockAfterSale: false, user: { personId: people.somchai.id, pin: false } })
  })

  it('locks lazily after idle plus grace, and neither a heartbeat nor a catalogue read revives it', async () => {
    const session = await login(people.somchai)
    await catalogue(session.cookie)
    await patchSession(session.sessionId, { counterActivityAt: ago(70), lastSeenAt: ago(600) })
    expect((await catalogue(session.cookie)).status).toBe(200)
    await patchSession(session.sessionId, { counterActivityAt: ago(80), lastSeenAt: ago(600) })
    const before = await sessionRow(session.sessionId)
    expect(await catalogue(session.cookie)).toMatchObject({ status: 423, data: { error: 'SESSION_LOCKED' } })
    expect((await call(heartbeatRoute.POST, session.cookie, { method: 'POST' })).status).toBe(423)
    expect((await call(viewerRoute.GET, session.cookie)).status).toBe(423)
    const after = await sessionRow(session.sessionId)
    expect(after.lockedAt).not.toBeNull()
    expect(after.counterActivityAt).toEqual(before.counterActivityAt)
    expect(after.lastSeenAt).toEqual(before.lastSeenAt)
  })

  it('moves activity on a heartbeat, and a status read moves nothing', async () => {
    const session = await login(people.somchai)
    await catalogue(session.cookie)
    await patchSession(session.sessionId, { counterActivityAt: ago(30), lastSeenAt: ago(600) })
    await status(session.cookie)
    expect((await sessionRow(session.sessionId)).lastSeenAt.getTime()).toBeLessThan(Date.now() - 500_000)
    expect((await call(heartbeatRoute.POST, session.cookie, { method: 'POST' })).status).toBe(200)
    expect((await sessionRow(session.sessionId)).counterActivityAt.getTime()).toBeGreaterThan(Date.now() - 10_000)
  })

  it('keeps the idle sign-out for a locked session', async () => {
    const session = await lockedCounter(people.somchai)
    await patchSession(session.sessionId, { lastSeenAt: ago(13 * 3600) })
    expect((await catalogue(session.cookie)).status).toBe(401)
  })
})

describe('unlock', () => {
  it('lists staff by name on the locked counter only', async () => {
    const session = await login(people.owner)
    await catalogue(session.cookie)
    expect((await status(session.cookie)).data.staff).toBeUndefined()
    await lock(session.cookie)
    const { data } = await status(session.cookie)
    expect(data).toMatchObject({ armed: true, locked: true, businessName: 'Lock Shop' })
    expect(data.staff).toEqual(expect.arrayContaining([
      { personId: people.somchai.id, displayName: 'Somchai', isOwner: false, blocked: false },
      { personId: people.owner.id, displayName: 'Kitti', isOwner: true, blocked: false },
    ]))
    expect(JSON.stringify(data)).not.toContain('scrypt')
  })

  it('revokes the locked row and creates a new PIN session without editing personId', async () => {
    const counter = await lockedCounter(people.owner)
    const locked = await sessionRow(counter.sessionId)
    const opened = await unlock(counter.cookie, people.somchai, PINS.somchai)
    expect(opened).toMatchObject({ status: 200, data: { user: { personId: people.somchai.id, displayName: 'Somchai', pin: true } } })
    expect(opened.cookie).not.toBe(counter.cookie)
    expect(opened.set).toMatch(/HttpOnly/i)
    expect(await sessionRow(counter.sessionId)).toMatchObject({ personId: people.owner.id, status: 'REVOKED', revokeReason: 'PIN_UNLOCK' })
    const next = await prisma.session.findFirst({ where: { personId: people.somchai.id, status: 'ACTIVE' } })
    expect(next).toMatchObject({ assurance: 'PIN', assuranceLevel: 'AAL1', elevatedUntil: null, counterBusinessId: business.id, counterAnchorPersonId: people.owner.id, lockedAt: null, pinFailures: 0, expiresAt: locked.expiresAt })
    expect((await catalogue(counter.cookie)).status).toBe(401)
    expect((await unlock(counter.cookie, people.somchai, PINS.somchai)).status).toBe(401)
    expect(await prisma.auditEvent.findFirst({ where: { entityId: next.id, action: 'POS_SCREEN_UNLOCKED' } })).toMatchObject({ actorId: people.somchai.id })
  })

  it('refuses a PIN without a live locked counter cookie', async () => {
    const session = await login(people.owner)
    expect((await unlock(session.cookie, people.somchai, PINS.somchai)).status).toBe(409)
    await catalogue(session.cookie)
    expect((await unlock(session.cookie, people.somchai, PINS.somchai)).status).toBe(409)
    expect((await unlock(null, people.somchai, PINS.somchai)).status).toBe(401)
  })

  it('blocks a person after 5 wrong attempts until a password sign-in', async () => {
    const counter = await lockedCounter(people.owner)
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(await unlock(counter.cookie, people.somchai, '1111')).toMatchObject({ status: 401, data: { error: 'PIN_INVALID', attemptsLeft: 5 - attempt } })
    }
    expect(await unlock(counter.cookie, people.somchai, PINS.somchai)).toMatchObject({ status: 429, data: { error: 'PIN_BLOCKED' } })
    expect((await status(counter.cookie)).data.staff.find((s) => s.personId === people.somchai.id).blocked).toBe(true)
    await login(people.somchai)
    expect((await unlock(counter.cookie, people.somchai, PINS.somchai)).status).toBe(200)
  })

  it('reserves attempts atomically under concurrent guesses', async () => {
    const counter = await lockedCounter(people.owner)
    const results = await Promise.all(Array.from({ length: 9 }, () => unlock(counter.cookie, people.somchai, '1111')))
    expect(results.filter((r) => r.status === 401)).toHaveLength(5)
    expect(results.filter((r) => r.status === 429)).toHaveLength(4)
    expect((await prisma.staffPosPin.findFirst({ where: { personId: people.somchai.id } })).failedAttempts).toBe(5)
  })

  it('lets only one of two concurrent unlocks win', async () => {
    const counter = await lockedCounter(people.owner)
    const results = await Promise.all([unlock(counter.cookie, people.somchai, PINS.somchai), unlock(counter.cookie, people.namfon, PINS.namfon)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 401])
    expect(await prisma.session.count({ where: { assurance: 'PIN', status: 'ACTIVE' } })).toBe(1)
  })

  it('ends the counter session after 10 consecutive failures on the device', async () => {
    const counter = await lockedCounter(people.owner)
    const targets = [people.somchai, people.namfon]
    for (let attempt = 0; attempt < 10; attempt += 1) await unlock(counter.cookie, targets[attempt % 2], '1111')
    expect(await sessionRow(counter.sessionId)).toMatchObject({ status: 'REVOKED', revokeReason: 'PIN_ATTEMPTS' })
    expect((await unlock(counter.cookie, people.owner, PINS.owner)).status).toBe(401)
  })

  it('counts a guess for someone with no PIN against the device only', async () => {
    const counter = await lockedCounter(people.owner)
    const stranger = await person('NoPin')
    expect(await unlock(counter.cookie, stranger, '4829')).toMatchObject({ status: 401, data: { error: 'PIN_INVALID' } })
    expect((await sessionRow(counter.sessionId)).pinFailures).toBe(1)
  })

  it('refuses a disabled person and one who lost the sale permission', async () => {
    const counter = await lockedCounter(people.owner)
    await prisma.person.update({ where: { id: people.somchai.id }, data: { accessDisabledAt: new Date() } })
    expect((await unlock(counter.cookie, people.somchai, PINS.somchai)).status).toBe(401)
    await prisma.person.update({ where: { id: people.somchai.id }, data: { accessDisabledAt: null } })
    await prisma.roleBinding.updateMany({ where: { personId: people.namfon.id }, data: { status: 'REVOKED' } })
    expect((await unlock(counter.cookie, people.namfon, PINS.namfon)).status).toBe(401)
    await prisma.roleBinding.updateMany({ where: { personId: people.namfon.id }, data: { status: 'ACTIVE' } })
  })

  it('fails closed without the pepper and spends no attempt', async () => {
    const counter = await lockedCounter(people.owner)
    const pepper = process.env.ZURI_PIN_PEPPER
    delete process.env.ZURI_PIN_PEPPER
    try {
      expect(await unlock(counter.cookie, people.somchai, PINS.somchai)).toMatchObject({ status: 503, data: { error: 'PIN_UNAVAILABLE' } })
    } finally { process.env.ZURI_PIN_PEPPER = pepper }
    expect((await sessionRow(counter.sessionId)).pinFailures).toBe(0)
  })
})

describe('the PIN session is deny-by-default', () => {
  it('is restricted unless a route allows it, and then resolves an attenuated viewer even for the OWNER', async () => {
    await prisma.platformGrant.create({ data: { personId: people.owner.id, capability: 'OPERATOR', status: 'ACTIVE' } })
    const pin = await pinSession(people.owner, PINS.owner)
    await expect(resolveRequestViewer(request(pin.cookie))).rejects.toMatchObject({ status: 403, message: 'PIN_SESSION_RESTRICTED' })
    expect((await createSessionPort().read(request(pin.cookie))).state).toBe('PIN_RESTRICTED')
    const viewer = await resolveRequestViewer(request(pin.cookie), { allowPinSession: true })
    expect(viewer).toMatchObject({ isPinSession: true, role: expect.stringMatching('MEMBER'), isOperator: false, isPlatform: false, ownedBusinessIds: [], ownedTenantIds: [], visibleBusinessIds: [business.id], visibleDomains: ['inventory', 'commerce'].sort() })
    expect(viewer.isSuperadmin).toBeUndefined()
    expect(viewer.permissionsByBusinessId[business.id].sort()).toEqual(['commerce.order.write', 'inventory.catalog.write'])
    await prisma.platformGrant.deleteMany({ where: { personId: people.owner.id } })
  })

  it('reaches the POS, order reads, viewer, scope and logout, and nothing else', async () => {
    const pin = await pinSession()
    expect((await catalogue(pin.cookie)).status).toBe(200)
    expect((await call(ordersRoute.GET, pin.cookie, { url: `/api/commerce/orders?businessId=${business.id}` })).status).toBe(200)
    expect((await call(ordersRoute.GET, pin.cookie, { url: `/api/commerce/orders?businessId=${otherBusiness.id}` })).status).toBe(404)
    expect((await call(viewerRoute.GET, pin.cookie)).data).toMatchObject({ isPinSession: true })
    const scope = (await call(scopeRoute.GET, pin.cookie, { url: '/api/scope' })).data
    expect(scope.businesses.map((b) => b.id)).toEqual([business.id])
    expect(scope.projects).toEqual([])
    expect(scope.workspaces).toEqual([])
    expect((await call(ordersRoute.POST, pin.cookie, { method: 'POST', body: { businessId: business.id } })).status).toBe(403)
    expect((await call(scopeRoute.POST, pin.cookie, { method: 'POST', body: {} })).status).toBe(403)
    expect((await saveSetting(pin.cookie, { enabled: false })).status).toBe(403)
    expect((await setPin(pin.cookie, people.somchai, '9073', { currentPassword: PASSWORD })).status).toBe(403)
    expect((await call(logoutRoute.POST, pin.cookie, { method: 'POST' })).status).toBe(200)
    expect((await catalogue(pin.cookie)).status).toBe(401)
  })

  it('cannot be elevated', async () => {
    const pin = await pinSession()
    const row = await sessionRow(pin.sessionId)
    await expect(elevateSession({ tokenHash: row.tokenHash, personId: row.personId })).rejects.toMatchObject({ status: 401 })
  })

  it('locks on idle like any other and can be unlocked again', async () => {
    const pin = await pinSession()
    await patchSession(pin.sessionId, { counterActivityAt: ago(120) })
    expect((await catalogue(pin.cookie)).status).toBe(423)
    const next = await unlock(pin.cookie, people.namfon, PINS.namfon)
    expect(next.status).toBe(200)
    expect((await prisma.session.findFirst({ where: { personId: people.namfon.id, status: 'ACTIVE' } })).counterAnchorPersonId).toBe(people.owner.id)
  })
})

describe('setting and resetting PINs', () => {
  it('needs the own current password for an own PIN', async () => {
    const session = await login(people.somchai)
    expect((await setPin(session.cookie, people.somchai, '9073')).status).toBe(403)
    expect((await setPin(session.cookie, people.somchai, '9073', { currentPassword: 'wrong-password' })).status).toBe(403)
    expect((await setPin(session.cookie, people.somchai, '9073', { currentPassword: PASSWORD })).status).toBe(200)
  })

  it('lets staff set only their own, and an OWNER set staff but never another OWNER', async () => {
    const staff = await login(people.somchai)
    expect((await setPin(staff.cookie, people.namfon, '9073', { currentPassword: PASSWORD })).status).toBe(404)
    const owner = await login(people.owner)
    const second = await person('SecondOwner', { role: 'OWNER' })
    expect(await setPin(owner.cookie, second, '9073')).toMatchObject({ status: 403, data: { error: 'PIN_TARGET_IS_OWNER' } })
    const outsider = await person('Outsider', { businessId: otherBusiness.id })
    expect((await setPin(owner.cookie, outsider, '9073')).status).toBe(404)
    expect((await setPin(owner.cookie, people.namfon, '1111')).data.error).toBe('PIN_TOO_SIMPLE')
  })

  it('audits who set it, never the PIN, and ends that person\'s PIN sessions', async () => {
    const pin = await pinSession()
    const owner = await login(people.owner)
    expect((await setPin(owner.cookie, people.somchai, '9073')).status).toBe(200)
    expect((await catalogue(pin.cookie)).status).toBe(401)
    const audits = await prisma.auditEvent.findMany({ where: { action: 'PIN_SET' } })
    expect(audits.at(-1)).toMatchObject({ actorId: people.owner.id })
    for (const audit of audits) expect(Object.keys(JSON.parse(audit.payloadJson)).sort()).toEqual(['businessId', 'self'])
    const row = await prisma.staffPosPin.findFirst({ where: { personId: people.somchai.id } })
    expect(row.pinHash).not.toContain('9073')
    expect(row.setByPersonId).toBe(people.owner.id)
  })

  it('shows an OWNER every staff member and a member only their own status', async () => {
    const owner = await login(people.owner)
    const all = (await call(pinsRoute.GET, owner.cookie, { url: `/api/auth/pos-lock/pins?businessId=${business.id}` })).data
    expect(all.staff.find((s) => s.personId === people.somchai.id)).toMatchObject({ hasPin: true, isOwner: false })
    const staff = await login(people.somchai)
    expect((await call(pinsRoute.GET, staff.cookie, { url: `/api/auth/pos-lock/pins?businessId=${business.id}` })).status).toBe(404)
    const mine = (await call(pinsRoute.GET, staff.cookie, { url: '/api/auth/pos-lock/pins' })).data
    expect(mine.businesses).toEqual([{ businessId: business.id, businessName: 'Lock Shop', enabled: true, hasPin: true, isOwner: false }])
  })

  it('only an OWNER saves the setting, and only within the offered idle times', async () => {
    const staff = await login(people.somchai)
    expect((await saveSetting(staff.cookie, { enabled: false })).status).toBe(404)
    const owner = await login(people.owner)
    expect((await saveSetting(owner.cookie, { idleSeconds: 3600 })).status).toBe(400)
  })

  it('disabling the lock ends locked and PIN sessions and disarms only unlocked ones', async () => {
    const owner = await login(people.owner)
    await catalogue(owner.cookie)
    const pin = await pinSession()
    const locked = await lockedCounter(people.namfon)
    const idle = await login(people.namfon)
    await catalogue(idle.cookie)
    await patchSession(idle.sessionId, { counterActivityAt: ago(3600) })
    expect((await saveSetting(owner.cookie, { enabled: false })).status).toBe(200)
    expect((await catalogue(pin.cookie)).status).toBe(401)
    expect((await catalogue(locked.cookie)).status).toBe(401)
    expect((await catalogue(idle.cookie)).status).toBe(401)
    expect(await sessionRow(owner.sessionId)).toMatchObject({ status: 'ACTIVE', counterBusinessId: null })
  })
})

describe('revocations reach the sessions anchored to a person', () => {
  it.each(['LOGOUT_ALL', 'PASSWORD_RESET'])('%s ends the PIN sessions unlocked from that person\'s counter', async (reason) => {
    const pin = await pinSession()
    await revokeAllSessions(people.owner.id, { reason })
    expect((await sessionRow(pin.sessionId)).status).toBe('REVOKED')
  })

  it('erasure revokes anchored sessions and removes the PIN', async () => {
    const boss = await person('Leaving', { role: 'OWNER' })
    const pin = await pinSession(people.somchai, PINS.somchai, boss)
    await prisma.staffPosPin.create({ data: { businessId: business.id, personId: boss.id, pinHash: 'x', setByPersonId: people.owner.id } })
    await prisma.membership.updateMany({ where: { personId: boss.id }, data: { status: 'REVOKED' } })
    await erasePrincipal({ tenantId: tenant.id, personId: boss.id })
    expect((await sessionRow(pin.sessionId)).status).toBe('REVOKED')
    expect(await prisma.staffPosPin.count({ where: { personId: boss.id } })).toBe(0)
  })

  it('a POS switch does not cascade', async () => {
    const elsewhere = await login(people.owner)
    await pinSession()
    expect((await sessionRow(elsewhere.sessionId)).status).toBe('ACTIVE')
  })
})

describe('checkout actor and lock after sale', () => {
  const sale = (actingPersonId) => ({
    businessId: business.id, branchId: branch.id, warehouseLocationId: warehouse.id,
    lines: [{ productId: product.id, qty: 1, unitPrice: 10 }], payment: { method: 'CASH', receivedAmount: 10 },
    ...(actingPersonId ? { actingPersonId } : {}),
  })
  const checkout = (cookie, body) => call(checkoutRoute.POST, cookie, { method: 'POST', body })

  it('records the sale under whoever saves it and refuses a mismatched actor', async () => {
    const pin = await pinSession()
    const orders = await prisma.salesOrder.count()
    expect(await checkout(pin.cookie, sale(people.owner.id))).toMatchObject({ status: 409, data: { error: 'POS_ACTOR_MISMATCH' } })
    expect((await checkout(pin.cookie, sale())).status).toBe(409)
    expect(await prisma.salesOrder.count()).toBe(orders)
    const done = await checkout(pin.cookie, sale(people.somchai.id))
    expect(done.status).toBe(200)
    expect((await prisma.salesOrder.findUnique({ where: { id: done.data.orderId } })).createdByPersonId).toBe(people.somchai.id)
    expect(done.data.lockedAfterSale).toBeUndefined()
  })

  it('locks the session in the same answer when lock-after-sale is on', async () => {
    const owner = await login(people.owner)
    await saveSetting(owner.cookie, { lockAfterSale: true })
    const session = await login(people.somchai)
    const done = await checkout(session.cookie, sale(people.somchai.id))
    expect(done).toMatchObject({ status: 200, data: { lockedAfterSale: true } })
    expect((await checkout(session.cookie, sale(people.somchai.id))).status).toBe(423)
    expect((await sessionRow(session.sessionId)).lockedAt).not.toBeNull()
  })

  it('refuses a sale from a locked counter without writing it', async () => {
    const counter = await lockedCounter(people.somchai)
    const orders = await prisma.salesOrder.count()
    expect((await checkout(counter.cookie, sale(people.somchai.id))).status).toBe(423)
    expect(await prisma.salesOrder.count()).toBe(orders)
  })
})

describe('authority removed after the counter was armed or the PIN was set', () => {
  const viewerOf = async () => resolveViewer({ principalId: people.owner.id })
  const asOwner = { resolve: viewerOf }
  const membershipOf = (who, businessId = business.id) => prisma.membership.findFirst({ where: { personId: who.id, businessId } })
  const remove = async (who) => revokeMembership({ membershipId: (await membershipOf(who)).id, reason: 'left the shop' }, asOwner)
  const permissions = async (who, role, domainKeys = ['commerce', 'inventory', 'projects']) =>
    updateUserPermissions({ membershipId: (await membershipOf(who)).id, role, domainKeys }, asOwner)
  /** A cashier of this Business who keeps another membership after leaving it. */
  async function twoShops(name = 'Dao') {
    const who = await person(name)
    await prisma.membership.create({ data: { personId: who.id, tenantId: tenant.id, businessId: otherBusiness.id, role: 'MEMBER', status: 'ACTIVE', domainKeysJson: '["commerce"]' } })
    const owner = await login(people.owner)
    expect((await setPin(owner.cookie, who, '2580')).status).toBe(200)
    return who
  }
  const pinsOf = (who) => prisma.staffPosPin.count({ where: { businessId: business.id, personId: who.id } })
  const dropDirectly = async (who) => prisma.membership.update({ where: { id: (await membershipOf(who)).id }, data: { status: 'REVOKED' } })

  it.each(['revoke', 'suspend', 'domain removal'])('%s in one Business ends that counter, although another membership remains', async (how) => {
    const dao = await twoShops()
    const counter = await lockedCounter(dao)
    const pin = await pinSession(dao, '2580')
    const elsewhere = await login(dao)
    if (how === 'revoke') await remove(dao)
    if (how === 'suspend') await suspendMembership({ membershipId: (await membershipOf(dao)).id, reason: 'investigating' }, asOwner)
    if (how === 'domain removal') await permissions(dao, 'MEMBER', ['projects'])
    expect((await sessionRow(counter.sessionId)).status).toBe('REVOKED')
    expect((await sessionRow(pin.sessionId)).status).toBe('REVOKED')
    // A session that never stood at this counter is not this rule's business.
    expect((await sessionRow(elsewhere.sessionId)).status).toBe('ACTIVE')
  })

  it('unlock and status refuse a counter whose anchor is no longer a cashier, whatever removed them', async () => {
    const dao = await twoShops()
    const read = await lockedCounter(dao)
    const guess = await lockedCounter(dao)
    const pin = await pinSession(people.somchai, PINS.somchai, dao)
    await dropDirectly(dao)
    expect((await status(read.cookie)).status).toBe(401)
    expect((await unlock(guess.cookie, people.somchai, PINS.somchai)).status).toBe(401)
    expect((await status(pin.cookie)).status).toBe(401)
    for (const session of [read, guess, pin]) expect((await sessionRow(session.sessionId)).status).toBe('REVOKED')
  })

  it('a password reset removes every PIN of that person', async () => {
    const dao = await twoShops()
    const { resetToken } = await mintPasswordReset({ targetPersonId: dao.id, viewer: await viewerOf() })
    expect((await resetPassword({ token: resetToken, newPassword: 'another-long-passphrase' })).success).toBe(true)
    expect(await pinsOf(dao)).toBe(0)
  })

  it('a password reset removes the PINs that account set for others, and their PIN sessions', async () => {
    const setter = await person('Setter', { role: 'OWNER' })
    const signedIn = await login(setter)
    expect((await setPin(signedIn.cookie, people.somchai, '3691')).status).toBe(200)
    const pin = await pinSession(people.somchai, '3691')
    const { resetToken } = await mintPasswordReset({ targetPersonId: setter.id, viewer: await viewerOf() })
    expect((await resetPassword({ token: resetToken, newPassword: 'another-long-passphrase' })).success).toBe(true)
    expect(await pinsOf(people.somchai)).toBe(0)
    expect((await sessionRow(pin.sessionId)).status).toBe('REVOKED')
    // A PIN somebody else set is not touched.
    expect(await pinsOf(people.namfon)).toBe(1)
  })

  it('a superadmin who is not OWNER by membership cannot set a staff PIN', async () => {
    const root = await person('Root', { role: 'MEMBER', roles: [] })
    const viewer = await resolveViewer({ principalId: root.id, superadminGrant: true })
    await expect(setStaffPin({ businessId: business.id, personId: people.somchai.id, pin: '3691' }, { viewer }))
      .rejects.toMatchObject({ status: 403, message: 'PIN_SETTER_NOT_OWNER' })
    const kept = await prisma.staffPosPin.findFirst({ where: { businessId: business.id, personId: people.somchai.id } })
    expect(kept.setByPersonId).toBe(people.owner.id)
  })

  it.each([
    ['a demotion', 'MEMBER', ['projects']],
    ['a promotion', 'OWNER', ['commerce', 'inventory', 'projects']],
  ])('%s whose audit cannot be written changes nothing', async (_name, role, domainKeys) => {
    const dao = await twoShops()
    const counter = await lockedCounter(dao)
    const failingAudit = (client) => new Proxy(client, {
      get(target, key) {
        if (key === 'auditEvent') return { create: async () => { throw new Error('audit unavailable') } }
        if (key === '$transaction') return (run) => target.$transaction((tx) => run(failingAudit(tx)))
        const value = target[key]
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const membership = await membershipOf(dao)
    await expect(updateUserPermissions({ membershipId: membership.id, role, domainKeys }, { ...asOwner, db: failingAudit(prisma) }))
      .rejects.toThrow('audit unavailable')
    expect(await membershipOf(dao)).toMatchObject({ role: 'MEMBER', domainKeysJson: membership.domainKeysJson })
    expect(await pinsOf(dao)).toBe(1)
    expect((await sessionRow(counter.sessionId)).status).toBe('ACTIVE')
  })

  it('promotion to OWNER removes a PIN someone else set, and keeps one the person set', async () => {
    const dao = await twoShops()
    await permissions(dao, 'OWNER')
    expect(await pinsOf(dao)).toBe(0)
    const own = await twoShops('Own')
    const session = await login(own)
    expect((await setPin(session.cookie, own, '3691', { currentPassword: PASSWORD })).status).toBe(200)
    await permissions(own, 'OWNER')
    expect(await pinsOf(own)).toBe(1)
  })

  it('a new OWNER grant is a promotion too', async () => {
    const dao = await twoShops()
    await grantBusinessMembership({ personId: dao.id, tenantId: tenant.id, businessId: null, scopeType: 'TENANT', role: 'OWNER', domainKeys: ['commerce'], actorId: people.owner.id, grantSource: 'ADMIN', action: 'MEMBERSHIP_GRANTED' })
    expect(await pinsOf(dao)).toBe(0)
  })

  it('a setter who stops being OWNER takes the PINs they set for others with them', async () => {
    const second = await person('Second', { role: 'OWNER' })
    const dao = await twoShops()
    const session = await login(second)
    expect((await setPin(session.cookie, second, '3691', { currentPassword: PASSWORD })).status).toBe(200)
    expect((await setPin(session.cookie, dao, '2580')).status).toBe(200)
    const pin = await pinSession(dao, '2580')
    await permissions(second, 'MEMBER')
    expect(await pinsOf(dao)).toBe(0)
    expect(await pinsOf(second)).toBe(1)
    expect((await sessionRow(pin.sessionId)).status).toBe('REVOKED')
  })

  it('refuses a PIN that outlived its authority through a writer that did not remove it', async () => {
    const second = await person('Second', { role: 'OWNER' })
    const bySecond = await twoShops('Bee')
    const session = await login(second)
    expect((await setPin(session.cookie, bySecond, '2580')).status).toBe(200)
    const promoted = await twoShops('Up')
    await prisma.membership.update({ where: { id: (await membershipOf(second)).id }, data: { role: 'MEMBER' } })
    await prisma.membership.update({ where: { id: (await membershipOf(promoted)).id }, data: { role: 'OWNER' } })
    const counter = await lockedCounter()
    const listed = (await status(counter.cookie)).data.staff.map((entry) => entry.personId)
    expect(listed).not.toContain(bySecond.id)
    expect(listed).not.toContain(promoted.id)
    expect((await unlock(counter.cookie, bySecond, '2580')).status).toBe(401)
    expect((await unlock(counter.cookie, promoted, '2580')).status).toBe(401)
    expect(await pinsOf(bySecond)).toBe(0)
    expect(await pinsOf(promoted)).toBe(0)
  })

  it('audits every wrong PIN with its target and session, never the PIN', async () => {
    const counter = await lockedCounter()
    const nobody = await person('No pin yet')
    for (const [who, pin] of [[people.somchai, '1470'], [people.somchai, '2581'], [nobody, '9630']]) await unlock(counter.cookie, who, pin)
    const events = await prisma.auditEvent.findMany({ where: { action: 'PIN_ATTEMPT_FAILED', entityId: { in: [people.somchai.id, nobody.id] }, payloadJson: { contains: counter.sessionId } } })
    expect(events.map((event) => event.entityId).sort()).toEqual([people.somchai.id, people.somchai.id, nobody.id].sort())
    // Random UUIDs and timestamps can contain any four digits, so they are removed
    // before looking for the PINs.
    const written = JSON.stringify(events)
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '')
      .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '')
    expect(written).not.toMatch(/1470|2581|9630/)
  })

  it('cannot be turned on without the pepper, and can still be turned off', async () => {
    const owner = await login(people.owner)
    await prisma.counterLockSetting.deleteMany({})
    const pepper = process.env.ZURI_PIN_PEPPER
    delete process.env.ZURI_PIN_PEPPER
    try {
      expect(await saveSetting(owner.cookie)).toMatchObject({ status: 503, data: { error: 'PIN_UNAVAILABLE' } })
      expect(await prisma.counterLockSetting.count()).toBe(0)
      expect((await saveSetting(owner.cookie, { enabled: false })).status).toBe(200)
    } finally {
      process.env.ZURI_PIN_PEPPER = pepper
    }
  })

  it('names the signed-in person even before the counter is armed', async () => {
    const session = await login(people.somchai)
    expect((await status(session.cookie)).data).toEqual({ armed: false, locked: false, user: { personId: people.somchai.id } })
  })
})

it('persists no PIN assurance Session without a counter to lock it', async () => {
  const sessionId = randomUUID()
  const token = generateSessionToken(people.somchai.id, { sessionId })
  await persistSession({ token, sessionId, personId: people.somchai.id, assurance: 'PIN' })
  expect((await createSessionPort({ }).read(request(token))).state).toBe('UNAUTHENTICATED')
})
