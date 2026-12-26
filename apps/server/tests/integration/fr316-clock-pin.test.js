// @req FR-316 — the venue clock tablet and the clock-only staff PIN: enrolment,
//   activation code, PIN limits and deletion rules, the punch, and everything the
//   device token must not reach.
// @spec ADR-132, ADR-127; docs/architecture/staff-shifts/clock-pin-proposal.md; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import {
  AUTH_SESSION_COOKIE, authenticateUser, generateSessionToken, hashPassword, mintPasswordReset, persistSession, resetPassword,
} from '@/modules/identity/auth-service'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { CLOCK_DEVICE_COOKIE, enrollClockDevice } from '@/modules/identity/clock-device-service'
import { activateClockPin, issueActivationCode, listClockPinPeople } from '@/modules/identity/clock-pin-service'
import { setStaffPin } from '@/modules/identity/pos-lock-service'
import { clockStaff } from '@/modules/shifts/application/clock-staff'
import { erasePrincipal } from '@/modules/identity/erase-principal'
import { updateBusinessCapability } from '@/modules/business/application/business-capability-service'
import { endEmployment, setEmploymentOnLeave } from '@/modules/people/application/employment-service'
import { createShift, publishShifts } from '@/modules/shifts/application/shift-service'
import { ROLE_INVENTORY_MANAGER, ROLE_SALES_REP } from '@/modules/identity/rbac'
import * as devicesRoute from '@/app/api/shifts/clock-devices/route'
import * as revokeRoute from '@/app/api/shifts/clock-devices/[deviceId]/revoke/route'
import * as codesRoute from '@/app/api/shifts/clock-codes/route'
import * as pinsRoute from '@/app/api/shifts/clock-pins/route'
import * as clearRoute from '@/app/api/shifts/clock-pins/clear-block/route'
import * as namesRoute from '@/app/api/clock/names/route'
import * as activateRoute from '@/app/api/clock/activate/route'
import * as punchRoute from '@/app/api/clock/punch/route'
import * as boardRoute from '@/app/api/shifts/board/route'
import * as managerPunchRoute from '@/app/api/shifts/punches/route'
import * as viewerRoute from '@/app/api/viewer/route'
import * as catalogueRoute from '@/app/api/commerce/pos/catalogue/route'
import * as unlockRoute from '@/app/api/auth/pos-lock/unlock/route'
import * as queueRoute from '@/app/api/display/queue/route'
import * as posPinsRoute from '@/app/api/auth/pos-lock/pins/route'

process.env.ZURI_SESSION_SECRET = 's'.repeat(40)
process.env.ZURI_PIN_PEPPER = 'e'.repeat(40)

const PASSWORD = 'correct-horse-battery'
const suffix = () => randomUUID().slice(0, 8).toUpperCase()
const HOUR = 60 * 60_000
let tenant, business, otherBusiness, branch, owner, ownerCookie, ownerViewer

async function person(name, { login = false, businessId = business.id, employed = true, role = null, roles = [] } = {}) {
  const code = `PER-CLK-${suffix()}`
  const row = await prisma.person.create({
    data: {
      code, displayName: name, email: `${code.toLowerCase()}@example.test`,
      ...(login ? { credential: { create: { passwordHash: hashPassword(PASSWORD) } } } : {}),
    },
  })
  if (role) {
    await prisma.membership.create({ data: { personId: row.id, tenantId: tenant.id, businessId, role, status: 'ACTIVE', domainKeysJson: JSON.stringify(['commerce', 'inventory', 'people']) } })
    for (const roleKey of roles) {
      await prisma.roleBinding.create({ data: { personId: row.id, tenantId: tenant.id, businessId, roleKey, scopeType: 'BUSINESS', status: 'ACTIVE' } })
    }
  }
  const employment = employed
    ? await prisma.employment.create({ data: { personId: row.id, tenantId: tenant.id, businessId } })
    : null
  return { ...row, employment }
}

async function login(who) {
  const result = await authenticateUser({ username: who.email, password: PASSWORD })
  expect(result.success).toBe(true)
  return result.token
}

async function call(handler, { cookie, device, method = 'GET', url = '/api/x', body, params, bearer } = {}) {
  const cookies = [cookie && `${AUTH_SESSION_COOKIE}=${cookie}`, device && `${CLOCK_DEVICE_COOKIE}=${device}`].filter(Boolean).join('; ')
  const response = await handler(new Request(`http://localhost${url}`, {
    method,
    headers: {
      ...(cookies ? { cookie: cookies } : {}), ...(body ? { 'content-type': 'application/json' } : {}),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), { params: params ?? {} })
  const data = await response.json().catch(() => ({}))
  return { status: response.status, data, set: response.headers.get('set-cookie') || '' }
}

/** A published shift of `who` that started an hour ago, on `branchId`. */
async function shiftNow(who, { branchId = branch.id, businessId = business.id, viewer = ownerViewer, startsIn = -1, hours = 8 } = {}) {
  const start = new Date(Date.now() + startsIn * HOUR)
  const end = new Date(start.getTime() + hours * HOUR)
  const shift = await prisma.shift.create({
    data: {
      tenantId: tenant.id, businessId, branchId, workDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(start),
      startAt: start, endAt: end, employmentId: who.employment.id, personId: who.id, status: 'PUBLISHED', publishedAt: new Date(),
    },
  })
  return shift
}

async function enroll(name = 'Front tablet', { cookie = ownerCookie, businessId = business.id, branchId = branch.id } = {}) {
  const res = await call(devicesRoute.POST, { cookie, method: 'POST', body: { businessId, branchId, name } })
  expect(res.status).toBe(200)
  const token = new RegExp(`${CLOCK_DEVICE_COOKIE}=([^;]*)`).exec(res.set)?.[1]
  return { token, id: res.data.device.id, set: res.set, data: res.data }
}

const issue = (who, { cookie = ownerCookie, businessId = business.id } = {}) =>
  call(codesRoute.POST, { cookie, method: 'POST', body: { businessId, personId: who.id } })
const activate = (device, code, pin = '5820', pinConfirm = pin) =>
  call(activateRoute.POST, { device: device.token, method: 'POST', body: { code, pin, pinConfirm } })
const punch = (device, who, pin, type = 'IN', requestKey = randomUUID()) =>
  call(punchRoute.POST, { device: device.token, method: 'POST', body: { personId: who.id, type, pin, requestKey } })
const names = (device) => call(namesRoute.GET, { device: device.token })

/** An employee without a login who has activated `pin` on `device`. */
async function withClockPin(device, name, pin = '5820', options) {
  const who = await person(name, options)
  const code = (await issue(who)).data.code
  expect((await activate(device, code, pin)).status).toBe(200)
  return who
}

const failures = (personId) => prisma.auditEvent.findMany({ where: { entityType: 'PERSON', entityId: personId, action: 'PIN_ATTEMPT_FAILED' } })

beforeAll(async () => {
  const id = suffix()
  const portfolio = await createPortfolio({ name: `CLK ${id}`, code: `PF-CLK-${id}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `CLK T ${id}`, code: `TNT-CLK-${id}` })
  business = await createBusiness({ tenantId: tenant.id, name: `CLK Biz ${id}`, code: `BUS-CLK-${id}` })
  otherBusiness = await createBusiness({ tenantId: tenant.id, name: `CLK Other ${id}`, code: `BUS-CLKO-${id}` })
  branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `Br ${id}`, code: `BR-CLK-${id}` })
  owner = await person('Owner', { login: true, role: 'OWNER', employed: false })
  await prisma.membership.create({ data: { personId: owner.id, tenantId: tenant.id, businessId: otherBusiness.id, role: 'OWNER', status: 'ACTIVE', domainKeysJson: JSON.stringify(['commerce', 'inventory', 'people']) } })
  ownerViewer = await resolveViewer({ principalId: owner.id })
  for (const row of [business, otherBusiness]) {
    const current = await prisma.business.findUnique({ where: { id: row.id } })
    await updateBusinessCapability(row.id, { version: current.version, capability: 'shifts', enabled: true }, { viewer: ownerViewer })
  }
  ownerCookie = await login(owner)
}, 120_000)

describe('clock device', () => {
  it('is enrolled by an OWNER, held as a hash in an HttpOnly Strict cookie for the clock routes only', async () => {
    const device = await enroll('Kitchen tablet')
    expect(device.token.length).toBeGreaterThanOrEqual(40)
    expect(device.set).toMatch(/HttpOnly/i)
    expect(device.set).toMatch(/SameSite=Strict/i)
    expect(device.set).toContain('Path=/api/clock')
    expect(JSON.stringify(device.data)).not.toContain(device.token)
    const row = await prisma.clockDevice.findUnique({ where: { id: device.id } })
    expect(row.tokenHash).toHaveLength(64)
    expect(row.tokenHash).not.toContain(device.token)
    const list = await call(devicesRoute.GET, { cookie: ownerCookie, url: `/api/shifts/clock-devices?businessId=${business.id}` })
    expect(list.data.devices.find((d) => d.id === device.id)).toMatchObject({ name: 'Kitchen tablet', state: 'ACTIVE' })
    expect(JSON.stringify(list.data)).not.toContain(row.tokenHash)
  })

  it('is refused to a non-owner and to a PIN Session', async () => {
    const manager = await person('Manager', { login: true, role: 'MEMBER', roles: [ROLE_SALES_REP, ROLE_INVENTORY_MANAGER] })
    const cookie = await login(manager)
    const body = { businessId: business.id, branchId: branch.id, name: 'x' }
    expect((await call(devicesRoute.POST, { cookie, method: 'POST', body })).status).toBe(404)
    const sessionId = randomUUID()
    const pinToken = generateSessionToken(owner.id, { sessionId })
    await persistSession({ token: pinToken, sessionId, personId: owner.id, assurance: 'PIN', counter: { counterBusinessId: business.id, counterIdleSeconds: 600, counterActivityAt: new Date(), counterAnchorPersonId: owner.id } })
    expect((await call(devicesRoute.POST, { cookie: pinToken, method: 'POST', body })).status).toBe(403)
    expect((await call(codesRoute.POST, { cookie: pinToken, method: 'POST', body: { businessId: business.id, personId: manager.id } })).status).toBe(403)
    expect((await call(devicesRoute.POST, { method: 'POST', body })).status).toBe(401)
  })

  it('stops working once revoked', async () => {
    const device = await enroll()
    const row = await prisma.clockDevice.findUnique({ where: { id: device.id } })
    expect((await names(device)).status).toBe(200)
    const revoked = await call(revokeRoute.POST, { cookie: ownerCookie, method: 'POST', params: { deviceId: device.id }, body: { version: row.version } })
    expect(revoked.status).toBe(200)
    expect((await names(device)).status).toBe(401)
    expect((await activate(device, '12345678')).status).toBe(401)
    expect((await punch(device, owner, '5820')).status).toBe(401)
  })

  it('opens no other API', async () => {
    const device = await enroll()
    for (const [handler, options] of [
      [boardRoute.GET, { url: `/api/shifts/board?businessId=${business.id}&branchId=${branch.id}` }],
      [managerPunchRoute.POST, { method: 'POST', body: {} }],
      [viewerRoute.GET, {}],
      [catalogueRoute.GET, { url: `/api/commerce/pos/catalogue?businessId=${business.id}` }],
      [devicesRoute.GET, { url: `/api/shifts/clock-devices?businessId=${business.id}` }],
      [codesRoute.POST, { method: 'POST', body: { businessId: business.id, personId: owner.id } }],
      [pinsRoute.GET, { url: `/api/shifts/clock-pins?businessId=${business.id}` }],
      [clearRoute.POST, { method: 'POST', body: { businessId: business.id, personId: owner.id } }],
      [unlockRoute.POST, { method: 'POST', body: { personId: owner.id, pin: '5820' } }],
    ]) {
      expect((await call(handler, { ...options, device: device.token })).status).toBe(401)
      // Presented as a session or a bearer it is still nothing.
      expect((await call(handler, { ...options, cookie: device.token })).status).toBe(401)
    }
    expect((await call(queueRoute.GET, { bearer: device.token })).status).toBe(401)
  })

  it('is refused while the module is off, and turning the module off revokes it', async () => {
    const otherBranch = await createBranch({ tenantId: tenant.id, businessId: otherBusiness.id, name: 'Other', code: `BR-CLKO-${suffix()}` })
    const device = await enroll('Other tablet', { businessId: otherBusiness.id, branchId: otherBranch.id })
    const who = await person('Elsewhere', { businessId: otherBusiness.id })
    const before = await prisma.business.findUnique({ where: { id: otherBusiness.id } })
    await prisma.business.update({ where: { id: otherBusiness.id }, data: { capabilitiesJson: '{}' } })
    expect((await names(device)).status).toBe(409)
    expect((await punch(device, who, '5820')).status).toBe(409)
    expect((await activate(device, '12345678')).status).toBe(409)
    expect((await issue(who, { businessId: otherBusiness.id })).status).toBe(409)
    await prisma.business.update({ where: { id: otherBusiness.id }, data: { capabilitiesJson: before.capabilitiesJson } })
    await updateBusinessCapability(otherBusiness.id, { version: before.version, capability: 'shifts', enabled: false }, { viewer: ownerViewer })
    expect(await prisma.clockDevice.findUnique({ where: { id: device.id } })).toMatchObject({ tokenHash: null, revokeReason: 'MODULE_DISABLED' })
    expect((await names(device)).status).toBe(401)
    const after = await prisma.business.findUnique({ where: { id: otherBusiness.id } })
    await updateBusinessCapability(otherBusiness.id, { version: after.version, capability: 'shifts', enabled: true }, { viewer: ownerViewer })
  })
})

describe('activation code', () => {
  it('lets a person with no login choose their own PIN once, stored only as hashes', async () => {
    const device = await enroll()
    const who = await person('Cook')
    const res = await issue(who)
    expect(res.status).toBe(200)
    expect(res.data.code).toMatch(/^\d{8}$/)
    expect(new Date(res.data.expiresAt) - Date.now()).toBeLessThanOrEqual(15 * 60_000)
    const stored = await prisma.staffPinActivation.findFirst({ where: { personId: who.id } })
    expect(stored.codeHash).not.toContain(res.data.code)

    expect((await activate(device, res.data.code, '5820', '5821')).status).toBe(400)
    expect((await activate(device, res.data.code, '1234')).status).toBe(400)
    const done = await activate(device, res.data.code, '5820')
    expect(done.status).toBe(200)
    expect(done.data).toEqual({ displayName: 'Cook' })
    const pin = await prisma.staffPosPin.findFirst({ where: { personId: who.id } })
    expect(pin).toMatchObject({ clockOnly: true, setByPersonId: owner.id, failedAttempts: 0 })
    expect(pin.pinHash).not.toContain('5820')
    expect((await activate(device, res.data.code, '5820')).status).toBe(401)
    const audit = await prisma.auditEvent.findMany({ where: { entityType: 'PERSON', entityId: who.id } })
    expect(JSON.stringify(audit)).not.toContain('5820')
  })

  it('is refused to a person with a login, a cashier, an OWNER, a non-employee and another Business', async () => {
    expect((await issue(await person('Has login', { login: true }))).data.error).toBe('PIN_TARGET_HAS_LOGIN')
    const passkey = await person('Passkey only')
    await prisma.passkeyCredential.create({ data: { personId: passkey.id, credentialId: `cred-${suffix()}`, publicKey: 'k' } })
    expect((await issue(passkey)).status).toBe(409)
    const cashier = await person('Cashier no login', { role: 'MEMBER', roles: [ROLE_SALES_REP, ROLE_INVENTORY_MANAGER] })
    expect((await issue(cashier)).data.error).toBe('PIN_TARGET_IS_CASHIER')
    const coOwner = await person('Co owner', { role: 'OWNER' })
    expect((await issue(coOwner)).status).toBe(403)
    expect((await issue(await person('Visitor', { employed: false }))).status).toBe(404)
    expect((await issue(await person('Other staff', { businessId: otherBusiness.id }))).status).toBe(404)
  })

  it('works only on a tablet of its Business, expires, and a new one replaces the old', async () => {
    const device = await enroll()
    const otherBranch = await createBranch({ tenantId: tenant.id, businessId: otherBusiness.id, name: 'Other', code: `BR-CLKO-${suffix()}` })
    const foreign = await enroll('Foreign', { businessId: otherBusiness.id, branchId: otherBranch.id })
    const who = await person('Waiter')
    const first = (await issue(who)).data.code
    expect((await activate(foreign, first)).status).toBe(401)
    const second = (await issue(who)).data.code
    if (first !== second) expect((await activate(device, first)).status).toBe(401)
    await prisma.staffPinActivation.updateMany({ where: { personId: who.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await activate(device, second)).status).toBe(401)
  })

  it('is burnt after five wrong entries on a tablet of the Business', async () => {
    const device = await enroll()
    const who = await person('Burn')
    const code = (await issue(who)).data.code
    const wrong = code === '00000000' ? '00000001' : '00000000'
    for (let i = 0; i < 5; i += 1) expect((await activate(device, wrong)).status).toBe(401)
    expect((await activate(device, code)).status).toBe(401)
    expect(await prisma.staffPosPin.count({ where: { personId: who.id } })).toBe(0)
  })

  it('is refused at use once the person got a login or the issuer is no longer OWNER', async () => {
    const device = await enroll()
    const who = await person('Late login')
    const code = (await issue(who)).data.code
    await prisma.personCredential.create({ data: { personId: who.id, passwordHash: hashPassword(PASSWORD) } })
    expect((await activate(device, code)).status).toBe(401)

    const second = await person('Second owner', { login: true, role: 'OWNER', employed: false })
    const staff = await person('Staff')
    const theirs = (await issue(staff, { cookie: await login(second) })).data.code
    await prisma.membership.updateMany({ where: { personId: second.id }, data: { status: 'SUSPENDED' } })
    expect((await activate(device, theirs)).status).toBe(401)
  })
})

describe('tablet punch', () => {
  it('lists only names with a shift now or soon, and nothing else about them', async () => {
    const device = await enroll()
    const now = await person('Now')
    const soon = await person('Soon')
    const later = await person('Later')
    const gone = await person('Ended')
    await shiftNow(now)
    await shiftNow(soon, { startsIn: 0.5 })
    await shiftNow(later, { startsIn: 5 })
    await shiftNow(gone, { startsIn: -10, hours: 8 })
    const res = await names(device)
    const listed = res.data.people.map((p) => p.personId)
    expect(listed).toEqual(expect.arrayContaining([now.id, soon.id]))
    expect(listed).not.toContain(later.id)
    expect(listed).not.toContain(gone.id)
    for (const entry of res.data.people) expect(Object.keys(entry).sort()).toEqual(['displayName', 'personId'])
    expect(Object.keys(res.data).sort()).toEqual(['branchName', 'people', 'serverNow'])
  })

  it('records one punch per request with method PIN and no reason, and audits it', async () => {
    const device = await enroll()
    const who = await withClockPin(device, 'Puncher')
    const shift = await shiftNow(who)
    const key = randomUUID()
    const first = await punch(device, who, '5820', 'IN', key)
    expect(first.status).toBe(200)
    expect(Object.keys(first.data).sort()).toEqual(['at', 'displayName', 'type'])
    expect((await punch(device, who, '5820', 'IN', key)).status).toBe(200)
    const rows = await prisma.timePunch.findMany({ where: { shiftId: shift.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ method: 'PIN', reason: null, recordedByPersonId: who.id, type: 'IN' })
    expect((await punch(device, who, '5820', 'BREAK_END', key)).data.error).toBe('REQUEST_KEY_REUSED')
    expect((await punch(device, who, '5820', 'IN')).data.error).toBe('PUNCH_SEQUENCE')
    expect((await punch(device, who, '5820', 'OUT')).status).toBe(200)
    const audit = await prisma.auditEvent.findFirst({ where: { entityType: 'TIME_PUNCH', entityId: rows[0].id } })
    expect(audit.payloadJson).toContain(device.id)
  })

  it('records one clock-in when two tablets press at once', async () => {
    const device = await enroll()
    const second = await enroll('Second tablet')
    const who = await withClockPin(device, 'Twice')
    const shift = await shiftNow(who)
    await Promise.all([punch(device, who, '5820'), punch(second, who, '5820')])
    expect(await prisma.timePunch.count({ where: { shiftId: shift.id } })).toBe(1)
  })

  it('refuses a person without a shift, without an ACTIVE Employment, of another Business or with no PIN', async () => {
    const device = await enroll()
    const who = await withClockPin(device, 'No shift')
    expect((await punch(device, who, '5820')).data.error).toBe('NO_SHIFT')
    await shiftNow(who)
    await prisma.employment.update({ where: { id: who.employment.id }, data: { status: 'ENDED', endAt: new Date() } })
    expect((await punch(device, who, '5820')).data.error).toBe('PIN_INVALID')
    expect((await names(device)).data.people.map((p) => p.personId)).not.toContain(who.id)
    // The clock-only PIN goes with the Employment.
    expect(await prisma.staffPosPin.count({ where: { personId: who.id } })).toBe(0)

    const other = await person('Other biz', { businessId: otherBusiness.id })
    expect((await punch(device, other, '5820')).data.error).toBe('PIN_INVALID')
    const none = await person('No pin')
    await shiftNow(none)
    expect((await punch(device, none, '5820')).data.error).toBe('PIN_INVALID')
  })
})

describe('clock limits', () => {
  it('blocks a person after five failures and lets an OWNER clear it', async () => {
    const device = await enroll()
    const who = await withClockPin(device, 'Blocked')
    await shiftNow(who)
    for (let i = 0; i < 5; i += 1) expect((await punch(device, who, '9999')).data.error).toBe('PIN_INVALID')
    expect((await punch(device, who, '5820')).status).toBe(429)
    const audit = await failures(who.id)
    expect(audit).toHaveLength(5)
    expect(audit[0].payloadJson).toContain(device.id)
    expect(JSON.stringify(audit)).not.toContain('9999')
    const listed = await call(pinsRoute.GET, { cookie: ownerCookie, url: `/api/shifts/clock-pins?businessId=${business.id}` })
    expect(listed.data.people.find((p) => p.personId === who.id)).toMatchObject({ pin: 'BLOCKED' })
    const cleared = await call(clearRoute.POST, { cookie: ownerCookie, method: 'POST', body: { businessId: business.id, personId: who.id } })
    expect(cleared.status).toBe(200)
    expect((await punch(device, who, '5820')).status).toBe(200)
  })

  it('stops a person after 20 failures in a day even with successful entries between', async () => {
    const who = await withClockPin(await enroll(), 'Daily')
    await shiftNow(who)
    for (let round = 0; round < 5; round += 1) {
      const device = await enroll(`Daily ${round}`)
      for (let i = 0; i < 4; i += 1) await punch(device, who, '9999')
      // A right PIN clears the five-try budget but not the day.
      expect((await punch(device, who, '5820', ['IN', 'BREAK_START', 'BREAK_END', 'OUT', 'OUT'][round])).status).toBe(round === 4 ? 429 : 200)
    }
    expect((await prisma.staffPosPin.findFirst({ where: { personId: who.id } })).clockDayFailures).toBe(20)
  })

  it('pauses a tablet after 10 consecutive failures and revokes it after 30 in a day', async () => {
    const device = await enroll('Limits')
    const nobody = { id: randomUUID() }
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < 10; i += 1) expect((await punch(device, nobody, '9999')).status).toBe(401)
      if (round < 2) {
        expect((await punch(device, nobody, '9999')).data.error).toBe('CLOCK_DEVICE_PAUSED')
        const row = await prisma.clockDevice.findUnique({ where: { id: device.id } })
        expect(row.pausedUntil - Date.now()).toBeGreaterThan(14 * 60_000)
        await prisma.clockDevice.update({ where: { id: device.id }, data: { pausedUntil: new Date(Date.now() - 1000) } })
      }
    }
    expect(await prisma.clockDevice.findUnique({ where: { id: device.id } })).toMatchObject({ tokenHash: null, revokeReason: 'DAILY_FAILURES' })
    expect((await names(device)).status).toBe(401)
  }, 120_000)
})

describe('clock-only PIN and POS', () => {
  it('never unlocks a POS counter, even when the person is a cashier', async () => {
    const device = await enroll()
    const who = await withClockPin(device, 'Future cashier', '4829')
    await prisma.membership.create({ data: { personId: who.id, tenantId: tenant.id, businessId: business.id, role: 'MEMBER', status: 'ACTIVE', domainKeysJson: JSON.stringify(['commerce', 'inventory']) } })
    for (const roleKey of [ROLE_SALES_REP, ROLE_INVENTORY_MANAGER]) {
      await prisma.roleBinding.create({ data: { personId: who.id, tenantId: tenant.id, businessId: business.id, roleKey, scopeType: 'BUSINESS', status: 'ACTIVE' } })
    }
    await prisma.counterLockSetting.upsert({ where: { businessId: business.id }, create: { businessId: business.id, enabled: true, updatedByPersonId: owner.id }, update: { enabled: true } })
    const sessionId = randomUUID()
    const token = generateSessionToken(owner.id, { sessionId })
    await persistSession({ token, sessionId, personId: owner.id, counter: { counterBusinessId: business.id, counterIdleSeconds: 60, counterActivityAt: new Date(), counterAnchorPersonId: owner.id, lockedAt: new Date() } })
    const res = await call(unlockRoute.POST, { cookie: token, method: 'POST', body: { personId: who.id, pin: '4829' } })
    expect(res.status).toBe(401)
    expect(res.data.error).toBe('PIN_INVALID')
    expect(res.set).not.toContain(AUTH_SESSION_COOKIE)
    expect(await prisma.session.count({ where: { personId: who.id } })).toBe(0)
    // Refused, not deleted: it still records time.
    expect(await prisma.staffPosPin.count({ where: { personId: who.id, clockOnly: true } })).toBe(1)
    const status = await call((await import('@/app/api/auth/pos-lock/status/route')).GET, { cookie: token })
    expect(status.data.staff.map((s) => s.personId)).not.toContain(who.id)
    const pins = await call(posPinsRoute.GET, { cookie: ownerCookie, url: `/api/auth/pos-lock/pins?businessId=${business.id}` })
    expect(pins.data.staff.find((s) => s.personId === who.id)).toMatchObject({ hasPin: false })
    await prisma.counterLockSetting.update({ where: { businessId: business.id }, data: { enabled: false } })
  })

  it('gives an employed non-cashier with a login a clock-only PIN, and a cashier the POS one', async () => {
    const device = await enroll()
    const cook = await person('Cook with login', { login: true, role: 'MEMBER' })
    await setStaffPin({ businessId: business.id, personId: cook.id, pin: '7391', currentPassword: PASSWORD }, { staff: clockStaff, viewer: await resolveViewer({ principalId: cook.id }) })
    expect(await prisma.staffPosPin.findFirst({ where: { personId: cook.id } })).toMatchObject({ clockOnly: true })
    await shiftNow(cook)
    expect((await punch(device, cook, '7391')).status).toBe(200)

    const noLogin = await person('No login member', { role: 'MEMBER' })
    await expect(setStaffPin({ businessId: business.id, personId: noLogin.id, pin: '7391' }, { staff: clockStaff, viewer: ownerViewer })).rejects.toMatchObject({ status: 404 })

    const seller = await person('Seller', { login: true, role: 'MEMBER', roles: [ROLE_SALES_REP, ROLE_INVENTORY_MANAGER] })
    await setStaffPin({ businessId: business.id, personId: seller.id, pin: '6284' }, { staff: clockStaff, viewer: ownerViewer })
    expect(await prisma.staffPosPin.findFirst({ where: { personId: seller.id } })).toMatchObject({ clockOnly: false })
    await shiftNow(seller)
    expect((await punch(device, seller, '6284')).status).toBe(200)
  })
})

describe('PIN deletion', () => {
  it('lists who needs a new code after the issuer stops being OWNER', async () => {
    const device = await enroll()
    const second = await person('Issuer', { login: true, role: 'OWNER', employed: false })
    const who = await person('Orphaned')
    const code = (await issue(who, { cookie: await login(second) })).data.code
    expect((await activate(device, code)).status).toBe(200)
    await shiftNow(who)
    await prisma.membership.updateMany({ where: { personId: second.id }, data: { status: 'SUSPENDED' } })
    const listed = await listClockPinPeople(business.id, { staff: clockStaff, viewer: ownerViewer })
    expect(listed.people.find((p) => p.personId === who.id)).toMatchObject({ hasLogin: false, pin: 'NONE', needsCode: true })
    expect(await prisma.staffPosPin.count({ where: { personId: who.id } })).toBe(0)
    expect((await punch(device, who, '5820')).data.error).toBe('PIN_INVALID')
  })

  it('deletes a PIN another person activated once the holder becomes OWNER', async () => {
    const device = await enroll()
    const who = await withClockPin(device, 'Promoted')
    await shiftNow(who)
    await prisma.membership.create({ data: { personId: who.id, tenantId: tenant.id, businessId: business.id, role: 'OWNER', status: 'ACTIVE' } })
    expect((await punch(device, who, '5820')).data.error).toBe('PIN_INVALID')
    expect(await prisma.staffPosPin.count({ where: { personId: who.id } })).toBe(0)
  })

  it('deletes the PINs and pending codes an account set when its password is reset', async () => {
    const device = await enroll()
    const second = await person('Reset owner', { login: true, role: 'OWNER', employed: false })
    const cookie = await login(second)
    const who = await person('Set by reset owner')
    const pending = await person('Pending')
    expect((await activate(device, (await issue(who, { cookie })).data.code)).status).toBe(200)
    await issue(pending, { cookie })
    const { resetToken } = await mintPasswordReset({ targetPersonId: second.id, viewer: ownerViewer })
    expect((await resetPassword({ token: resetToken, newPassword: 'another-long-passphrase' })).success).toBe(true)
    expect(await prisma.staffPosPin.count({ where: { personId: who.id } })).toBe(0)
    expect(await prisma.staffPinActivation.count({ where: { personId: pending.id } })).toBe(0)
  })

  it('deletes it on leave, on the end of the Employment and on erasure', async () => {
    const device = await enroll()
    const leaving = await withClockPin(device, 'On leave')
    await setEmploymentOnLeave(leaving.employment.id, { viewer: ownerViewer })
    expect(await prisma.staffPosPin.count({ where: { personId: leaving.id } })).toBe(0)
    const ended = await withClockPin(device, 'Leaver')
    await endEmployment(ended.employment.id, { reason: 'left', viewer: ownerViewer })
    expect(await prisma.staffPosPin.count({ where: { personId: ended.id } })).toBe(0)
    const erased = await withClockPin(device, 'Erased')
    await issue(erased)
    await erasePrincipal({ tenantId: tenant.id, personId: erased.id })
    expect(await prisma.staffPosPin.count({ where: { personId: erased.id } })).toBe(0)
    expect(await prisma.staffPinActivation.count({ where: { personId: erased.id } })).toBe(0)
  })
})

describe('service entry points', () => {
  it('fail closed without the pepper', async () => {
    const who = await person('No pepper')
    await expect(issueActivationCode({ businessId: business.id, personId: who.id }, { staff: clockStaff, viewer: ownerViewer, env: {} })).rejects.toMatchObject({ status: 503 })
    const { token } = await enrollClockDevice({ businessId: business.id, branchId: branch.id, name: 'svc' }, { viewer: ownerViewer })
    const device = await prisma.clockDevice.findFirst({ where: { name: 'svc' } })
    expect(token).toBeTruthy()
    await expect(activateClockPin(device, { code: '12345678', pin: '5820', pinConfirm: '5820' }, { env: {}, staff: clockStaff })).rejects.toMatchObject({ status: 503 })
  })
})
