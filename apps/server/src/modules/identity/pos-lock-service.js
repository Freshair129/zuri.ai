// @req FR-301 — POS screen lock: arming a counter, lock, unlock, the OWNER's
// setting and staff PINs.
// @req FR-316 — a clock-only PIN is never a counter PIN; an employed non-cashier
// with a login sets one through the same authority rules.
// @spec SDD-115, ADR-127; BR-001; SEC-001; SEC-018
// @tested tests/integration/pos-screen-lock.test.js
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import prisma from '@/lib/db'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { generateSessionToken, persistSession, requireSessionSecret, verifyPassword } from './auth-service'
import { counterIdleCutoff, COUNTER_IDLE_SECONDS, isSessionLocked, PIN_ASSURANCE } from './counter-lock'
import { clockPinStaff } from './clock-pin-service'
import { cashier, isPinCurrent, isOwnerNow } from './counter-authority'
import { consumeRateLimit } from './rate-limit'
import { resolveRequestViewer } from './request-viewer'
import { createSessionPort } from './session-port'
import { ownsBusiness, seesBusiness } from './viewer-authority'
import { assertPinAcceptable, hashStaffPin, PIN_DEVICE_MAX_ATTEMPTS, PIN_MAX_ATTEMPTS, PIN_PATTERN, requirePinPepper, verifyStaffPin } from './staff-pin'

const PASSWORD_CHECK_LIMIT = { limit: 5, windowSeconds: 15 * 60 }

const failure = (status, code, details = {}) => Object.assign(new Error(code), { status, code, ...details })
const notFound = () => failure(404, 'NOT_FOUND')
const zId = z.string().trim().min(1).max(100)
const zUnlock = z.object({ personId: zId, pin: z.string().regex(PIN_PATTERN) }).strict()
const zSetting = z.object({
  businessId: zId,
  enabled: z.boolean(),
  idleSeconds: z.number().int().min(COUNTER_IDLE_SECONDS.min).max(COUNTER_IDLE_SECONDS.max),
  lockAfterSale: z.boolean(),
}).strict()
const zSetPin = z.object({ businessId: zId, personId: zId, pin: z.string().max(20), currentPassword: z.string().max(500).optional() }).strict()

const revocation = (reason, now) => ({ status: 'REVOKED', revokedAt: now, revokeReason: reason, version: { increment: 1 } })

/** The session of a POS or lock request; PIN sessions are allowed here. */
export async function readPosSession(request, options = {}) {
  let session
  try {
    session = await createSessionPort({ allowPinSession: true, ...options }).read(request)
  } catch {
    throw failure(503, 'SESSION_UNAVAILABLE')
  }
  if (session.state !== 'AUTHENTICATED' && session.state !== 'LOCKED') throw failure(401, 'AUTH_REQUIRED')
  return session
}

/** Viewer and session of a POS catalogue or checkout request. */
export async function resolvePosRequest(request) {
  let session = null
  const port = createSessionPort({ allowPinSession: true })
  const viewer = await resolveRequestViewer(request, {
    allowPinSession: true,
    sessionPort: { read: async (req) => { session = await port.read(req); return session } },
  })
  return { viewer, session }
}

/**
 * Arm this Session as a counter of the Business, when its lock is on. Never
 * refreshes the activity of an already armed counter and never disarms.
 */
export async function armCounterSession({ session, viewer, businessId }, { db = prisma, now = new Date() } = {}) {
  if (!session?.sessionId || typeof businessId !== 'string' || !seesBusiness(viewer, businessId)) return null
  const setting = await db.counterLockSetting.findUnique({ where: { businessId } })
  if (!setting?.enabled) return null
  const open = { id: session.sessionId, status: 'ACTIVE', lockedAt: null }
  await db.session.updateMany({
    where: { ...open, OR: [{ counterBusinessId: null }, { counterBusinessId: { not: businessId } }] },
    data: { counterBusinessId: businessId, counterIdleSeconds: setting.idleSeconds, counterActivityAt: now },
  })
  await db.session.updateMany({
    where: { ...open, counterBusinessId: businessId, counterAnchorPersonId: null },
    data: { counterAnchorPersonId: viewer.principal.id },
  })
  return setting
}

/** A saved sale is activity; with lock-after-sale it is also the last one. */
export async function settleCounterAfterSale({ session, setting }, { db = prisma, now = new Date() } = {}) {
  if (!setting) return false
  await db.session.updateMany({
    where: { id: session.sessionId, status: 'ACTIVE', lockedAt: null },
    data: setting.lockAfterSale ? { lockedAt: now } : { counterActivityAt: now },
  })
  return setting.lockAfterSale
}

/** Everyone who may work this Business's counter. */
async function counterStaff(db, businessId, personIds = null) {
  const business = await db.business.findUnique({ where: { id: businessId }, select: { tenantId: true } })
  if (!business) return []
  const ids = personIds ?? (await db.membership.findMany({
    where: { tenantId: business.tenantId, status: 'ACTIVE', OR: [{ businessId }, { businessId: null }] },
    select: { personId: true },
  })).map((row) => row.personId)
  const staff = await Promise.all([...new Set(ids)].map((id) => cashier(db, id, businessId)))
  return staff.filter(Boolean)
    .map(({ person, isOwner }) => ({ personId: person.id, displayName: person.displayName, isOwner }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'th'))
}

async function currentPinHolders(db, staff, pinByPerson) {
  // The lock screen polls this: one lookup per setter, not one per PIN.
  const setters = new Map()
  const current = await Promise.all(staff.map((entry) => isPinCurrent(db, pinByPerson.get(entry.personId), entry.isOwner, setters)))
  return staff.filter((_, index) => current[index])
}

async function armedRow(db, sessionId) {
  const row = await db.session.findUnique({ where: { id: sessionId } })
  if (!row?.counterBusinessId) return { row, setting: null }
  const setting = await db.counterLockSetting.findUnique({ where: { businessId: row.counterBusinessId } })
  return { row, setting: setting?.enabled ? setting : null }
}

/**
 * A counter stands on the person who signed in with a password. Once they are no
 * longer a cashier of the Business, the Session on it is ended.
 */
async function requireAnchorCashier(db, row, now) {
  if (await cashier(db, row.counterAnchorPersonId ?? row.personId, row.counterBusinessId)) return
  const ended = await db.session.updateMany({ where: { id: row.id, status: 'ACTIVE' }, data: revocation('COUNTER_ANCHOR_REMOVED', now) })
  if (ended.count) {
    await recordAudit(db, { entityType: 'SESSION', entityId: row.id, action: 'POS_SCREEN_SIGNED_OUT', actorType: 'SYSTEM', actorId: null, payload: { businessId: row.counterBusinessId, reason: 'COUNTER_ANCHOR_REMOVED' } })
  }
  throw failure(401, 'AUTH_REQUIRED')
}

/** `user.personId` is sent even before arming, so a tab can notice a change of person. */
export async function getLockStatus(session, { db = prisma, now = new Date() } = {}) {
  const { row, setting } = await armedRow(db, session.sessionId)
  const locked = session.state === 'LOCKED'
  if (!row?.counterBusinessId || (!setting && !locked)) return { armed: false, locked: false, user: { personId: session.principalId } }
  const businessId = row.counterBusinessId
  // An open password Session holds only its own authority; a locked or PIN one leans on the anchor.
  if (locked || row.assurance === PIN_ASSURANCE) await requireAnchorCashier(db, row, now)
  const [business, person] = await Promise.all([
    db.business.findUnique({ where: { id: businessId }, select: { name: true } }),
    db.person.findUnique({ where: { id: session.principalId }, select: { displayName: true } }),
  ])
  const status = {
    armed: true,
    locked,
    businessId,
    businessName: business?.name ?? null,
    idleSeconds: setting?.idleSeconds ?? row.counterIdleSeconds,
    lockAfterSale: setting?.lockAfterSale ?? false,
    user: { personId: session.principalId, displayName: person?.displayName ?? null, pin: row.assurance === PIN_ASSURANCE },
  }
  if (!locked) return status
  const pins = await db.staffPosPin.findMany({ where: { businessId, clockOnly: false }, select: { businessId: true, personId: true, setByPersonId: true, failedAttempts: true } })
  const byPerson = new Map(pins.map((pin) => [pin.personId, pin]))
  const staff = await currentPinHolders(db, await counterStaff(db, businessId, [...byPerson.keys()]), byPerson)
  return { ...status, staff: staff.map((entry) => ({ ...entry, blocked: byPerson.get(entry.personId).failedAttempts >= PIN_MAX_ATTEMPTS })) }
}

/** Real input at the counter. It cannot revive a locked or idle-expired Session. */
export async function recordCounterActivity(session, { db = prisma, now = new Date() } = {}) {
  if (session.state === 'LOCKED') throw failure(423, 'SESSION_LOCKED')
  const row = await db.session.findUnique({ where: { id: session.sessionId } })
  if (!row?.counterBusinessId) return { armed: false }
  const updated = await db.session.updateMany({
    where: { id: row.id, status: 'ACTIVE', lockedAt: null, counterActivityAt: { gte: counterIdleCutoff(row.counterIdleSeconds, now.getTime()) } },
    data: { counterActivityAt: now },
  })
  if (updated.count !== 1) throw failure(423, 'SESSION_LOCKED')
  return { armed: true }
}

export async function lockCounter(session, { db = prisma, now = new Date() } = {}) {
  if (session.state === 'LOCKED') return { locked: true }
  const updated = await db.session.updateMany({
    where: { id: session.sessionId, status: 'ACTIVE', lockedAt: null, counterBusinessId: { not: null } },
    data: { lockedAt: now },
  })
  if (updated.count !== 1) throw failure(409, 'POS_LOCK_NOT_ARMED')
  return { locked: true }
}

/**
 * Unlock a locked counter as `personId`. The locked row is revoked and a new PIN
 * Session is created; a Session's person is never edited. Both attempt budgets
 * are reserved before the PIN is checked, so concurrent guesses cannot exceed them.
 */
export async function unlockCounter(session, input, { db = prisma, env = process.env, now = new Date() } = {}) {
  if (session.state !== 'LOCKED') throw failure(409, 'POS_NOT_LOCKED')
  const { personId, pin } = zUnlock.parse(input)
  const { row, setting } = await armedRow(db, session.sessionId)
  if (!row || !setting) throw failure(409, 'POS_LOCK_NOT_ARMED')
  const businessId = row.counterBusinessId
  await requireAnchorCashier(db, row, now)
  requirePinPepper(env)

  const locked = { id: row.id, status: 'ACTIVE', lockedAt: { not: null } }
  const device = await db.session.updateMany({
    where: { ...locked, pinFailures: { lt: PIN_DEVICE_MAX_ATTEMPTS } },
    data: { pinFailures: { increment: 1 } },
  })
  if (device.count !== 1) throw failure(401, 'AUTH_REQUIRED')

  const endIfExhausted = async () => {
    const ended = await db.session.updateMany({
      where: { ...locked, pinFailures: { gte: PIN_DEVICE_MAX_ATTEMPTS } },
      data: revocation('PIN_ATTEMPTS', now),
    })
    if (ended.count) {
      await recordAudit(db, { entityType: 'SESSION', entityId: row.id, action: 'POS_SCREEN_SIGNED_OUT', actorType: 'SYSTEM', actorId: null, payload: { businessId, reason: 'PIN_ATTEMPTS' } })
    }
  }

  // The target and the Session, never the PIN. No daily cap (ADR-127).
  const recordWrongPin = () => recordAudit(db, { entityType: 'PERSON', entityId: personId, action: 'PIN_ATTEMPT_FAILED', actorType: 'SYSTEM', actorId: null, payload: { businessId, sessionId: row.id } })

  // A clock-only PIN is invisible here: refused as if there were none, and kept.
  const pinRow = await db.staffPosPin.findFirst({ where: { businessId, personId, clockOnly: false } })
  let target = pinRow ? await cashier(db, personId, businessId) : null
  if (target && !(await isPinCurrent(db, pinRow, target.isOwner))) {
    await db.staffPosPin.deleteMany({ where: { id: pinRow.id } })
    target = null
  }
  if (!target) {
    await recordWrongPin()
    await endIfExhausted()
    throw failure(401, 'PIN_INVALID')
  }

  const reserved = await db.staffPosPin.updateMany({
    where: { id: pinRow.id, failedAttempts: { lt: PIN_MAX_ATTEMPTS } },
    data: { failedAttempts: { increment: 1 } },
  })
  if (reserved.count !== 1) {
    await endIfExhausted()
    throw failure(429, 'PIN_BLOCKED')
  }

  if (!verifyStaffPin(pin, pinRow.pinHash, { businessId, personId }, { env })) {
    await recordWrongPin()
    const fresh = await db.staffPosPin.findUnique({ where: { id: pinRow.id }, select: { failedAttempts: true } })
    const attemptsLeft = Math.max(0, PIN_MAX_ATTEMPTS - (fresh?.failedAttempts ?? PIN_MAX_ATTEMPTS))
    if (!attemptsLeft) {
      await recordAudit(db, { entityType: 'PERSON', entityId: personId, action: 'PIN_BLOCKED', actorType: 'SYSTEM', actorId: null, payload: { businessId } })
    }
    await endIfExhausted()
    throw failure(401, 'PIN_INVALID', { attemptsLeft })
  }

  const sessionId = randomUUID()
  const remember = session.counter.remember
  const secret = requireSessionSecret(env)
  const expiresAtSeconds = Math.floor(new Date(row.expiresAt).getTime() / 1000)
  const token = generateSessionToken(personId, { secret, sessionId, remember, now: now.getTime(), expiresAtSeconds })

  await db.$transaction(async (tx) => {
    const replaced = await tx.session.updateMany({ where: locked, data: revocation('PIN_UNLOCK', now) })
    if (replaced.count !== 1) throw failure(401, 'AUTH_REQUIRED')
    await tx.staffPosPin.updateMany({ where: { id: pinRow.id }, data: { failedAttempts: 0 } })
    await persistSession({
      token, sessionId, personId, db: tx, env, secret, now: now.getTime(), assurance: PIN_ASSURANCE,
      counter: {
        counterBusinessId: businessId,
        counterIdleSeconds: setting.idleSeconds,
        counterActivityAt: now,
        counterAnchorPersonId: row.counterAnchorPersonId ?? row.personId,
      },
    })
    await recordAudit(tx, { entityType: 'SESSION', entityId: sessionId, action: 'POS_SCREEN_UNLOCKED', actorId: personId, payload: { businessId, previousSessionId: row.id } })
  })

  return {
    token,
    maxAge: remember ? Math.max(0, expiresAtSeconds - Math.floor(now.getTime() / 1000)) : null,
    user: { personId, displayName: target.person.displayName, pin: true },
  }
}

const settingDto = (businessId, row) => ({
  businessId,
  enabled: row?.enabled ?? false,
  idleSeconds: row?.idleSeconds ?? COUNTER_IDLE_SECONDS.default,
  lockAfterSale: row?.lockAfterSale ?? false,
  maxAttempts: PIN_MAX_ATTEMPTS,
})

export async function getLockSetting(businessId, { viewer, db = prisma } = {}) {
  if (!ownsBusiness(viewer, businessId)) throw notFound()
  return settingDto(businessId, await db.counterLockSetting.findUnique({ where: { businessId } }))
}

/**
 * Turning the lock off never unlocks anything: locked and PIN sessions of the
 * Business are revoked, and only open password sessions are disarmed.
 */
export async function saveLockSetting(input, { viewer, db = prisma, env = process.env, now = new Date() } = {}) {
  const { businessId, ...values } = zSetting.parse(input)
  if (!ownsBusiness(viewer, businessId)) throw notFound()
  // Never turn on a lock that no PIN could open.
  if (values.enabled) requirePinPepper(env)
  const data = { ...values, updatedByPersonId: viewer.principal.id }
  return db.$transaction(async (tx) => {
    const armed = await tx.session.findMany({ where: { counterBusinessId: businessId, status: 'ACTIVE' } })
    // Judged against the limit they were armed with, before any change to it.
    const lockedIds = armed.filter((row) => isSessionLocked(row, now.getTime())).map((row) => row.id)
    const saved = await tx.counterLockSetting.upsert({
      where: { businessId },
      create: { businessId, ...data },
      update: { ...data, version: { increment: 1 } },
    })
    if (!values.enabled) {
      await tx.session.updateMany({
        where: { counterBusinessId: businessId, status: 'ACTIVE', OR: [{ assurance: PIN_ASSURANCE }, { id: { in: lockedIds } }] },
        data: revocation('POS_LOCK_DISABLED', now),
      })
      await tx.session.updateMany({
        where: { counterBusinessId: businessId, status: 'ACTIVE' },
        data: { counterBusinessId: null, counterIdleSeconds: null, counterActivityAt: null, counterAnchorPersonId: null },
      })
    } else {
      // A longer idle limit must not revive a counter that had already expired.
      await tx.session.updateMany({ where: { id: { in: lockedIds }, lockedAt: null }, data: { lockedAt: now } })
      await tx.session.updateMany({ where: { counterBusinessId: businessId, status: 'ACTIVE' }, data: { counterIdleSeconds: values.idleSeconds } })
    }
    await recordAudit(tx, { entityType: 'BUSINESS', entityId: businessId, action: 'POS_LOCK_SETTING_CHANGED', actorId: viewer.principal.id, payload: values })
    return settingDto(businessId, saved)
  })
}

/** The OWNER's staff PIN table of one Business. */
export async function listStaffPins(businessId, { viewer, db = prisma } = {}) {
  if (!ownsBusiness(viewer, businessId)) throw notFound()
  const [staff, pins] = await Promise.all([
    counterStaff(db, businessId),
    db.staffPosPin.findMany({ where: { businessId, clockOnly: false }, select: { businessId: true, personId: true, setByPersonId: true, updatedAt: true, failedAttempts: true } }),
  ])
  const byPerson = new Map(pins.map((pin) => [pin.personId, pin]))
  const holders = await currentPinHolders(db, staff.filter((entry) => byPerson.has(entry.personId)), byPerson)
  const current = new Set(holders.map((entry) => entry.personId))
  return {
    businessId,
    staff: staff.map((entry) => ({
      ...entry,
      self: entry.personId === viewer.principal.id,
      hasPin: current.has(entry.personId),
      blocked: current.has(entry.personId) && byPerson.get(entry.personId).failedAttempts >= PIN_MAX_ATTEMPTS,
      updatedAt: current.has(entry.personId) ? byPerson.get(entry.personId).updatedAt : null,
    })),
  }
}

/** The signed-in person's own PIN state in each Business whose counter they may work. */
export async function listOwnPins({ viewer, db = prisma } = {}) {
  const personId = viewer.principal.id
  const businesses = await db.business.findMany({
    where: { id: { in: viewer.visibleBusinessIds } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  })
  const result = []
  for (const business of businesses) {
    const self = await cashier(db, personId, business.id)
    if (!self) continue
    const [setting, pin] = await Promise.all([
      db.counterLockSetting.findUnique({ where: { businessId: business.id } }),
      db.staffPosPin.findFirst({ where: { businessId: business.id, personId, clockOnly: false }, select: { id: true } }),
    ])
    result.push({ businessId: business.id, businessName: business.name, enabled: setting?.enabled ?? false, hasPin: Boolean(pin), isOwner: self.isOwner })
  }
  return { businesses: result }
}

/**
 * Set or reset a PIN. The caller holds a password or passkey Session (the route
 * resolves the viewer without the PIN allowance). Own PIN: current password.
 * An OWNER: staff of their Business, never another OWNER.
 */
export async function setStaffPin(input, { viewer, staff, db = prisma, env = process.env, now = new Date() } = {}) {
  const { businessId, personId, pin, currentPassword } = zSetPin.parse(input)
  const actorId = viewer.principal.id
  const self = personId === actorId
  if (!seesBusiness(viewer, businessId) || (!self && !ownsBusiness(viewer, businessId))) throw notFound()
  const seller = await cashier(db, personId, businessId)
  // FR-316 — an employed person who is not a cashier gets a clock-only PIN.
  const target = seller ?? await clockPinStaff(db, personId, businessId, staff)
  if (!target) throw notFound()
  const clockOnly = !seller
  if (!self && target.isOwner) throw failure(403, 'PIN_TARGET_IS_OWNER')
  // The PIN is judged by Membership at use, so it is refused here rather than
  // deleted at the first unlock at the cost of a device attempt.
  if (!self && !(await isOwnerNow(db, actorId, businessId))) throw failure(403, 'PIN_SETTER_NOT_OWNER')
  assertPinAcceptable(pin)
  requirePinPepper(env)
  if (self) {
    if (!currentPassword) throw failure(403, 'CURRENT_PASSWORD_REQUIRED')
    await consumeRateLimit({ key: `POS_PIN_PASSWORD:${actorId}`, ...PASSWORD_CHECK_LIMIT, db })
    const credential = await db.personCredential.findUnique({ where: { personId: actorId }, select: { passwordHash: true } })
    if (!verifyPassword(currentPassword, credential?.passwordHash)) throw failure(403, 'CURRENT_PASSWORD_INVALID')
  }
  const pinHash = hashStaffPin(pin, { businessId, personId }, { env })
  await db.$transaction(async (tx) => {
    await tx.staffPosPin.upsert({
      where: { businessId_personId: { businessId, personId } },
      create: { businessId, personId, pinHash, setByPersonId: actorId, clockOnly },
      update: { pinHash, setByPersonId: actorId, clockOnly, failedAttempts: 0, version: { increment: 1 } },
    })
    await tx.session.updateMany({ where: { personId, assurance: PIN_ASSURANCE, status: 'ACTIVE' }, data: revocation('PIN_CHANGED', now) })
    await recordAudit(tx, { entityType: 'PERSON', entityId: personId, action: 'PIN_SET', actorId, payload: { businessId, self, ...(clockOnly ? { clockOnly } : {}) } })
  })
  return { businessId, personId, hasPin: true }
}
