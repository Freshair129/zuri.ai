import { describe, expect, it, vi } from 'vitest'

// Wraps (never replaces) scryptSync so the consumer's cost can be asserted
// structurally — "was a key derived?" — instead of by timing.
const { scryptSpy } = vi.hoisted(() => ({ scryptSpy: vi.fn() }))
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal()
  scryptSpy.mockImplementation(actual.scryptSync)
  return { ...actual, scryptSync: scryptSpy, default: { ...actual, scryptSync: scryptSpy } }
})
import { makeOperatorViewer, makeViewer, ownsElsewhere } from '../factories/viewer'
import {
  PASSWORD_RESET_TTL_MS,
  hashPasswordResetToken,
  mintPasswordReset,
  resetPassword,
  verifyPassword,
} from '@/modules/identity/auth-service'

// @req FR-104 — mint is authority-gated and hash-bound; consume is single-use,
// expiring, generic-on-failure, and evicts every live session.
// @spec SDD-054, SEC-008, SEC-014
// @tested tests/unit/password-reset-service.test.js

const TARGET = { id: 'per-target', code: 'PER-TARGET', displayName: 'Staff' }

// The target's standing, as rows. The default is the one shape an owner may
// reset: a single ACTIVE MEMBER grant on a Business the caller owns, and
// nothing anywhere else.
const MEMBER_OF_B1 = { tenantId: 't-1', businessId: 'b-1', scopeType: 'BUSINESS', role: 'MEMBER', status: 'ACTIVE', expiresAt: null }

function mintDb({
  memberships = [MEMBER_OF_B1],
  platformGrant = null,
  foreignRole = null,
  foreignWorkspace = null,
} = {}) {
  const created = []
  return {
    created,
    person: { findUnique: vi.fn().mockResolvedValue(TARGET) },
    business: {
      findMany: vi.fn(async ({ where }) => where.id.in.map((id) => ({
        id, tenantId: id === 'b-1' ? 't-1' : `t-of-${id}`, tenant: { portfolioId: id === 'b-1' ? 'pf-1' : `pf-of-${id}` },
      }))),
    },
    membership: { findMany: vi.fn().mockResolvedValue(memberships) },
    platformGrant: { findFirst: vi.fn().mockResolvedValue(platformGrant) },
    roleBinding: { findFirst: vi.fn().mockResolvedValue(foreignRole) },
    workspaceMembership: { findFirst: vi.fn().mockResolvedValue(foreignWorkspace) },
    passwordResetToken: {
      create: vi.fn(async ({ data }) => { created.push(data); return { id: 'prt-1', ...data } }),
    },
    auditEvent: { create: vi.fn(async ({ data }) => ({ id: 'audit-1', ...data })) },
  }
}

describe('mintPasswordReset authority', () => {
  it('lets an owner of a Business the target belongs to mint, and stores only the hash', async () => {
    const db = mintDb()
    const viewer = makeViewer({ ownedBusinessIds: ['b-1'], visibleBusinessIds: ['b-1'] })

    const result = await mintPasswordReset({ targetPersonId: TARGET.id, viewer, db })

    expect(result.resetToken).toMatch(/^[a-f0-9]{64}$/)
    // The stored column carries the digest, never the raw secret (SEC-014).
    expect(db.created[0].token).toBe(hashPasswordResetToken(result.resetToken))
    expect(db.created[0].token).not.toBe(result.resetToken)
    // The authority read is scoped to the target, and to grants still live.
    expect(db.membership.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ personId: TARGET.id }),
    }))
  })

  it('lets the installation operator mint without a membership lookup', async () => {
    const db = mintDb({ memberships: [] })
    const result = await mintPasswordReset({ targetPersonId: TARGET.id, viewer: makeOperatorViewer(), db })
    expect(result.resetToken).toBeTruthy()
    expect(db.membership.findMany).not.toHaveBeenCalled()
  })

  // The operator path is unconditional: none of the owner-only confinement
  // tests below apply to it.
  it('lets the installation operator mint for a platform principal with standing everywhere', async () => {
    const db = mintDb({
      memberships: [{ ...MEMBER_OF_B1, tenantId: 't-9', businessId: 'b-9', role: 'OWNER' }],
      platformGrant: { id: 'pg-1' },
    })
    const result = await mintPasswordReset({ targetPersonId: TARGET.id, viewer: makeOperatorViewer(), db })
    expect(result.resetToken).toBeTruthy()
    expect(db.platformGrant.findFirst).not.toHaveBeenCalled()
  })

  it('refuses an owner of somewhere else — the global OWNER label is not authority here', async () => {
    const db = mintDb()
    await expect(
      mintPasswordReset({ targetPersonId: TARGET.id, viewer: ownsElsewhere(), db }),
    ).rejects.toMatchObject({ status: 403 })
    expect(db.passwordResetToken.create).not.toHaveBeenCalled()
  })

  // @req FR-104 — governing one Membership is not authority over the account.
  // Each row is a way the target stands outside the caller's scope; every one
  // of them answers with the same status and the same message.
  const REFUSAL = 'Minting a password reset requires owner authority over a Business this person belongs to'
  const owner = () => makeViewer({ ownedBusinessIds: ['b-1'], visibleBusinessIds: ['b-1'] })
  it.each([
    ['no Membership on a Business the caller owns', { memberships: [] }],
    ['only a SUSPENDED Membership there', { memberships: [{ ...MEMBER_OF_B1, status: 'SUSPENDED' }] }],
    ['only an expired Membership there', { memberships: [{ ...MEMBER_OF_B1, expiresAt: new Date(Date.now() - 1000) }] }],
    ['an ACTIVE Membership in another Tenant as well', {
      memberships: [MEMBER_OF_B1, { ...MEMBER_OF_B1, tenantId: 't-2', businessId: 'b-2' }],
    }],
    ['a SUSPENDED Membership in another Tenant as well', {
      memberships: [MEMBER_OF_B1, { ...MEMBER_OF_B1, tenantId: 't-2', businessId: 'b-2', status: 'SUSPENDED' }],
    }],
    ['OWNER of a sibling Business the caller does not own', {
      memberships: [MEMBER_OF_B1, { ...MEMBER_OF_B1, businessId: 'b-sibling', role: 'OWNER' }],
    }],
    ['tenant-wide OWNER of a Tenant the caller does not own', {
      memberships: [MEMBER_OF_B1, { ...MEMBER_OF_B1, businessId: null, scopeType: 'TENANT', role: 'OWNER' }],
    }],
    ['a platform grant', { platformGrant: { id: 'pg-1' } }],
    ['a role binding in another Tenant', { foreignRole: { id: 'rb-1' } }],
    ['a Workspace membership outside the caller\'s Portfolios', { foreignWorkspace: { id: 'wm-1' } }],
  ])('refuses an owner when the target has %s', async (_label, standing) => {
    const db = mintDb(standing)
    await expect(
      mintPasswordReset({ targetPersonId: TARGET.id, viewer: owner(), db }),
    ).rejects.toMatchObject({ status: 403, message: REFUSAL })
    expect(db.passwordResetToken.create).not.toHaveBeenCalled()
    expect(db.auditEvent.create).not.toHaveBeenCalled()
  })

  it('still lets an owner mint for a co-owner whose ownership the caller shares', async () => {
    const db = mintDb({ memberships: [{ ...MEMBER_OF_B1, role: 'OWNER' }] })
    const result = await mintPasswordReset({ targetPersonId: TARGET.id, viewer: owner(), db })
    expect(result.resetToken).toBeTruthy()
  })

  it('refuses a plain member', async () => {
    const db = mintDb()
    const viewer = makeViewer({ visibleBusinessIds: ['b-1'], ownedBusinessIds: [] })
    await expect(
      mintPasswordReset({ targetPersonId: TARGET.id, viewer, db }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('404s an unknown target before any authority reasoning', async () => {
    const db = mintDb()
    db.person.findUnique.mockResolvedValue(null)
    await expect(
      mintPasswordReset({ targetPersonId: 'nope', viewer: makeOperatorViewer(), db }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('audits who minted for whom, with no token material in any form', async () => {
    const db = mintDb()
    const viewer = makeViewer({ ownedBusinessIds: ['b-1'], visibleBusinessIds: ['b-1'], principal: { id: 'per-owner' } })
    const result = await mintPasswordReset({ targetPersonId: TARGET.id, viewer, db })

    const audit = db.auditEvent.create.mock.calls[0][0].data
    expect(audit.action).toBe('PASSWORD_RESET_MINTED')
    expect(audit.actorId).toBe('per-owner')
    expect(audit.payloadJson).not.toContain(result.resetToken)
    expect(audit.payloadJson).not.toContain(hashPasswordResetToken(result.resetToken))
  })
})

function consumeDb(record, { claimCount = 1, transactionError } = {}) {
  const state = { credential: null, used: null, revoked: 0 }
  const tx = {
    personCredential: {
      upsert: vi.fn(async ({ update, create }) => {
        if (transactionError) throw transactionError
        state.credential = update.passwordHash || create.passwordHash
      }),
    },
    auditEvent: { create: vi.fn(async ({ data }) => ({ id: 'audit-2', ...data })) },
    staffPosPin: { findMany: vi.fn(async () => []), deleteMany: vi.fn(async () => ({ count: 0 })) },
    staffPinActivation: { deleteMany: vi.fn(async () => ({ count: 0 })) },
  }
  return {
    state,
    tx,
    passwordResetToken: {
      findUnique: vi.fn().mockResolvedValue(record),
      updateMany: vi.fn(async ({ where, data }) => {
        if (where.usedAt === null) {
          if (claimCount === 1) state.used = data.usedAt
          return { count: claimCount }
        }

        const ownsClaim = state.used instanceof Date && state.used.getTime() === where.usedAt.getTime()
        if (ownsClaim && data.usedAt === null) state.used = null
        return { count: ownsClaim ? 1 : 0 }
      }),
    },
    $transaction: vi.fn(async (fn) => fn(tx)),
    session: {
      updateMany: vi.fn(async () => { state.revoked = 2; return { count: 2 } }),
    },
  }
}

const liveRecord = () => ({
  id: 'prt-1', personId: TARGET.id, usedAt: null, expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
})

describe('resetPassword consumption', () => {
  it('sets the credential, burns the token, and revokes every active session', async () => {
    const db = consumeDb(liveRecord())
    const result = await resetPassword({ token: 'raw-token', newPassword: 'a-new-password', db })

    expect(result.success).toBe(true)
    expect(verifyPassword('a-new-password', db.state.credential)).toBe(true)
    expect(db.state.used).toBeInstanceOf(Date)
    expect(db.tx.staffPosPin.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ personId: TARGET.id }, { setByPersonId: TARGET.id }] } })
    expect(db.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'prt-1',
        usedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      data: { usedAt: expect.any(Date) },
    })
    // A stolen session must not survive the reset that exists to evict it.
    expect(db.session.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ personId: TARGET.id }, { counterAnchorPersonId: TARGET.id }], status: 'ACTIVE' },
      data: expect.objectContaining({ revokeReason: 'PASSWORD_RESET' }),
    }))
  })

  it('looks the token up by digest, so the raw value never reaches a query', async () => {
    const db = consumeDb(liveRecord())
    await resetPassword({ token: 'raw-token', newPassword: 'a-new-password', db })
    expect(db.passwordResetToken.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { token: hashPasswordResetToken('raw-token') },
    }))
  })

  it('returns the generic failure without opening a transaction when the token claim loses', async () => {
    const db = consumeDb(liveRecord(), { claimCount: 0 })

    const result = await resetPassword({ token: 'raw-token', newPassword: 'a-new-password', db })

    expect(result).toEqual({ success: false, error: 'INVALID_OR_EXPIRED_TOKEN' })
    expect(db.passwordResetToken.updateMany).toHaveBeenCalledTimes(1)
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(db.tx.personCredential.upsert).not.toHaveBeenCalled()
    expect(db.tx.auditEvent.create).not.toHaveBeenCalled()
    expect(db.session.updateMany).not.toHaveBeenCalled()
    expect(db.state.credential).toBeNull()
    expect(db.state.revoked).toBe(0)
  })

  it('releases the claim and rethrows a transaction error without revoking sessions', async () => {
    const transactionError = new Error('credential write failed')
    const db = consumeDb(liveRecord(), { transactionError })

    await expect(resetPassword({ token: 'raw-token', newPassword: 'a-new-password', db })).rejects.toBe(transactionError)

    expect(db.passwordResetToken.updateMany).toHaveBeenCalledTimes(2)
    expect(db.passwordResetToken.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'prt-1', usedAt: expect.any(Date) },
      data: { usedAt: null },
    })
    expect(db.state.used).toBeNull()
    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(db.session.updateMany).not.toHaveBeenCalled()
  })

  it.each([
    ['unknown', null],
    ['already used', { ...liveRecord(), usedAt: new Date() }],
    ['expired', { ...liveRecord(), expiresAt: new Date(Date.now() - 1000) }],
  ])('answers a %s token with the one generic failure', async (_label, record) => {
    const db = consumeDb(record)
    const result = await resetPassword({ token: 'raw-token', newPassword: 'a-new-password', db })
    expect(result).toEqual({ success: false, error: 'INVALID_OR_EXPIRED_TOKEN' })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('rejects a weak password before touching the database', async () => {
    const db = consumeDb(liveRecord())
    scryptSpy.mockClear()
    const result = await resetPassword({ token: 'raw-token', newPassword: 'short', db })
    expect(result).toEqual({ success: false, error: 'PASSWORD_INVALID' })
    expect(db.passwordResetToken.findUnique).not.toHaveBeenCalled()
    expect(scryptSpy).not.toHaveBeenCalled()
  })

  // The CPU-DoS guard: the route is public, so a token that cannot succeed must
  // cost a lookup, never a key derivation.
  it.each([
    ['unknown', null],
    ['already used', { ...liveRecord(), usedAt: new Date() }],
    ['expired', { ...liveRecord(), expiresAt: new Date(Date.now() - 1000) }],
  ])('derives no key (no scrypt) for a %s token', async (_label, record) => {
    const db = consumeDb(record)
    scryptSpy.mockClear()
    const result = await resetPassword({ token: 'garbage-token', newPassword: 'a-new-password', db })
    expect(result).toEqual({ success: false, error: 'INVALID_OR_EXPIRED_TOKEN' })
    expect(db.passwordResetToken.findUnique).toHaveBeenCalledTimes(1)
    expect(scryptSpy).not.toHaveBeenCalled()
  })

  it('derives exactly one key, and only after the token proved live', async () => {
    const db = consumeDb(liveRecord())
    scryptSpy.mockClear()
    db.passwordResetToken.findUnique.mockImplementation(async () => {
      expect(scryptSpy).not.toHaveBeenCalled() // the lookup precedes the derivation
      return liveRecord()
    })
    const result = await resetPassword({ token: 'raw-token', newPassword: 'a-new-password', db })
    expect(result).toEqual({ success: true })
    expect(scryptSpy).toHaveBeenCalledTimes(1)
  })

  // PASSWORD_INVALID is judged independently of the token, so it never means
  // "your token was real": an attacker gets the same answer for a garbage token.
  it('answers a weak password identically whether or not the token is real', async () => {
    const real = await resetPassword({ token: 'raw-token', newPassword: 'short', db: consumeDb(liveRecord()) })
    const garbage = await resetPassword({ token: 'garbage', newPassword: 'short', db: consumeDb(null) })
    expect(real).toEqual({ success: false, error: 'PASSWORD_INVALID' })
    expect(garbage).toEqual(real)
  })
})
