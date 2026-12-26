// @req FR-301 — PIN rules, PIN hashing, lock predicates and the PIN viewer.
// @spec SDD-115, ADR-127
// @tested tests/unit/identity/pos-screen-lock-rules.test.js
import { describe, expect, it } from 'vitest'
import { assertPinAcceptable, hashStaffPin, verifyStaffPin } from '@/modules/identity/staff-pin'
import { COUNTER_LOCK_GRACE_SECONDS, isCounterIdleExpired, isSessionLocked, isUnrestrictedSession } from '@/modules/identity/counter-lock'
import { attenuateViewerForPin } from '@/modules/identity/pin-viewer'
import { ROLE_PERMISSIONS } from '@/modules/identity/rbac'

const env = { ZURI_PIN_PEPPER: 'p'.repeat(32) }
const scope = { businessId: 'b-1', personId: 'per-1' }

import { makeViewer } from '../../factories/viewer'

describe('PIN rules', () => {
  it.each(['4829', '90317', '582047', '1124', '1357'])('accepts %s', (pin) => expect(() => assertPinAcceptable(pin)).not.toThrow())
  it.each(['123', '1234567', '12a4', '', ' 4829', '1111', '000000', '1234', '4321', '345678', '987654', '8901', '1098', '1212', '123123', '4747'])(
    'refuses %j', (pin) => expect(() => assertPinAcceptable(pin)).toThrow(/PIN_(INVALID_FORMAT|TOO_SIMPLE)/))
  it('refuses a number that only looks like a PIN', () => expect(() => assertPinAcceptable(4829)).toThrow('PIN_INVALID_FORMAT'))
})

describe('PIN hashing', () => {
  it('salts per row, never stores the PIN and binds Business and Person', () => {
    const first = hashStaffPin('4829', scope, { env })
    const second = hashStaffPin('4829', scope, { env })
    expect(first).not.toBe(second)
    expect(first).not.toContain('4829')
    expect(verifyStaffPin('4829', first, scope, { env })).toBe(true)
    expect(verifyStaffPin('4828', first, scope, { env })).toBe(false)
    expect(verifyStaffPin('4829', first, { ...scope, personId: 'per-2' }, { env })).toBe(false)
    expect(verifyStaffPin('4829', first, { ...scope, businessId: 'b-2' }, { env })).toBe(false)
    expect(verifyStaffPin('4829', first, scope, { env: { ZURI_PIN_PEPPER: 'q'.repeat(32) } })).toBe(false)
  })
  it.each([{}, { ZURI_PIN_PEPPER: '' }, { ZURI_PIN_PEPPER: 'short' }])('fails closed without a pepper %j', (bad) => {
    expect(() => hashStaffPin('4829', scope, { env: bad })).toThrow('PIN_UNAVAILABLE')
    expect(() => verifyStaffPin('4829', 'scrypt$00$00', scope, { env: bad })).toThrow('PIN_UNAVAILABLE')
  })
})

describe('lock predicates', () => {
  const now = Date.parse('2026-12-25T10:00:00Z')
  const armed = (ago) => ({ assurance: 'PASSWORD', counterBusinessId: 'b-1', counterIdleSeconds: 60, counterActivityAt: new Date(now - ago * 1000), lockedAt: null })
  it('locks only after the idle limit plus the grace period', () => {
    expect(isCounterIdleExpired(armed(60 + COUNTER_LOCK_GRACE_SECONDS), now)).toBe(false)
    expect(isCounterIdleExpired(armed(61 + COUNTER_LOCK_GRACE_SECONDS), now)).toBe(true)
  })
  it('never locks a session no counter armed, and fails closed on a half-armed row', () => {
    expect(isSessionLocked({ assurance: 'PASSWORD' }, now)).toBe(false)
    expect(isCounterIdleExpired({ ...armed(0), counterActivityAt: null }, now)).toBe(true)
  })
  it('treats locked, idle-expired and PIN rows as restricted', () => {
    expect(isUnrestrictedSession(armed(0), now)).toBe(true)
    expect(isUnrestrictedSession({ ...armed(0), lockedAt: new Date(now) }, now)).toBe(false)
    expect(isUnrestrictedSession(armed(3600), now)).toBe(false)
    expect(isUnrestrictedSession({ ...armed(0), assurance: 'PIN' }, now)).toBe(false)
    expect(isUnrestrictedSession(null, now)).toBe(false)
  })
})

describe('PIN viewer attenuation', () => {
  const owner = {
    ...makeViewer({
      principal: { id: 'per-1', code: 'P', displayName: 'Owner' }, visibleBusinessIds: ['b-1', 'b-2'], ownedBusinessIds: ['b-1', 'b-2'], ownedTenantIds: ['t-1'],
      domainsByBusinessId: { 'b-1': ['projects', 'platform', 'commerce', 'inventory'], 'b-2': ['projects', 'platform', 'commerce', 'inventory'] },
      visibleDomains: ['projects', 'platform', 'commerce', 'inventory'], permissionsByBusinessId: { 'b-1': Object.values(ROLE_PERMISSIONS).flat() },
    }),
    isSuperadmin: true, isPlatform: true, isOperator: true, ownedPortfolioIds: ['pf-1'],
  }
  it('gives an OWNER cashier access to the counter Business only', () => {
    const viewer = attenuateViewerForPin(owner, 'b-1')
    expect(viewer).toEqual({
      principal: owner.principal, role: expect.stringMatching('MEMBER'), isPinSession: true, pinCounterBusinessId: 'b-1', isPlatform: false, isOperator: false,
      visibleBusinessIds: ['b-1'], ownedBusinessIds: [], ownedTenantIds: [],
      domainsByBusinessId: { 'b-1': ['commerce', 'inventory'] }, visibleDomains: ['commerce', 'inventory'],
      rolesByBusinessId: {}, permissionsByBusinessId: { 'b-1': ['commerce.order.write', 'inventory.catalog.write'] },
    })
  })
  it('adds nothing the person did not already hold', () => {
    const member = makeViewer({ principal: owner.principal, ownedBusinessIds: [], visibleDomains: ['commerce'], domainsByBusinessId: { 'b-1': ['commerce'] }, permissionsByBusinessId: { 'b-1': ['commerce.payment.verify'] } })
    const viewer = attenuateViewerForPin(member, 'b-1')
    expect(viewer.permissionsByBusinessId).toEqual({ 'b-1': [] })
    expect(viewer.domainsByBusinessId).toEqual({ 'b-1': ['commerce'] })
    expect(attenuateViewerForPin(member, 'b-9')).toMatchObject({ visibleBusinessIds: [], visibleDomains: [] })
  })
})
