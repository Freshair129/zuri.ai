// @req FR-316 — the clock PIN: a one-time activation code for a person without a
//   login, activation on an enrolled tablet, the PIN check before a punch, the
//   attempt limits, the OWNER's block clearing and the deletion rules. A PIN
//   made here is clock-only: it never unlocks a POS counter.
//   Whether someone is staff is the caller's `staff` port: `identity` never reads
//   the HR record itself (ADR-078 D1).
// @spec ADR-132, ADR-127, ADR-078 D1; docs/architecture/staff-shifts/clock-pin-proposal.md §2–§4; SEC-001; SEC-018
// @tested tests/integration/fr316-clock-pin.test.js
import { createHmac, randomInt } from 'node:crypto'
import { z } from 'zod'
import prisma from '@/lib/db'
import { businessHasCapability } from '@/lib/business-capabilities'
import { recordAudit } from '@/modules/project-manager/application/audit'
import {
  assertClockOwner, clockDayKey, clockFailure, recordDeviceFailure, releaseDeviceAttempt, reserveDeviceAttempt, cancelDeviceAttempt,
} from './clock-device-service'
import { cashier, isOwnerNow, isPinCurrent } from './counter-authority'
import { assertDomainVisible } from './viewer-domains'
import { assertPinAcceptable, hashStaffPin, PIN_MAX_ATTEMPTS, PIN_PATTERN, requirePinPepper, verifyStaffPin } from './staff-pin'

export const CLOCK_DAILY_FAILURES = 20
export const ACTIVATION_CODE_MINUTES = 15
export const ACTIVATION_CODE_ATTEMPTS = 5

const zId = z.string().trim().min(1).max(100)
const zTarget = z.object({ businessId: zId, personId: zId }).strict()
const zActivate = z.object({ code: z.string().regex(/^\d{8}$/), pin: z.string().max(20), pinConfirm: z.string().max(20) }).strict()
const zCheck = z.object({ personId: zId, pin: z.string().regex(PIN_PATTERN) })

const codeHashOf = (businessId, code, env) => createHmac('sha256', requirePinPepper(env))
  .update(`clock-code:${businessId}:${code}`, 'utf8').digest('hex')

/** The OWNER, on a viewer who may see people data. */
async function assertPinOwner(db, viewer, businessId) {
  assertDomainVisible(viewer, businessId, 'people')
  return assertClockOwner(db, viewer, businessId)
}

/** A person who can sign in sets their own PIN under ADR-127, not by code. */
export async function hasLogin(db, personId) {
  const [password, passkey] = await Promise.all([
    db.personCredential.findUnique({ where: { personId }, select: { id: true } }),
    db.passkeyCredential.findFirst({ where: { personId, status: 'ACTIVE' }, select: { id: true } }),
  ])
  return Boolean(password || passkey)
}

const enabledPerson = async (db, personId) => {
  const person = await db.person.findUnique({ where: { id: personId }, select: { id: true, displayName: true, accessDisabledAt: true } })
  return person && !person.accessDisabledAt ? person : null
}

/**
 * Who besides a cashier may set a PIN under ADR-127: an actively employed person
 * with a login, in a Business with shifts on. Their PIN is clock-only.
 */
export async function clockPinStaff(db, personId, businessId, staff) {
  if (!staff) return null
  const business = await db.business.findUnique({ where: { id: businessId }, select: { capabilitiesJson: true } })
  if (!business || !businessHasCapability(business, 'shifts')) return null
  const person = await enabledPerson(db, personId)
  if (!person || !(await staff.isActive(db, businessId, personId)) || !(await hasLogin(db, personId))) return null
  return { person, isOwner: await isOwnerNow(db, personId, businessId) }
}

/** Why an activation code may not exist for this person, or null. */
async function codeRefusal(db, businessId, personId, staff) {
  const person = await enabledPerson(db, personId)
  if (!person || !(await staff.isActive(db, businessId, personId))) return clockFailure(404, 'NOT_FOUND')
  if (await hasLogin(db, personId)) return clockFailure(409, 'PIN_TARGET_HAS_LOGIN')
  if (await isOwnerNow(db, personId, businessId)) return clockFailure(403, 'PIN_TARGET_IS_OWNER')
  // A cashier's PIN opens the POS; a clock-only one must not replace it.
  if (await cashier(db, personId, businessId)) return clockFailure(409, 'PIN_TARGET_IS_CASHIER')
  return null
}

/** OWNER on a password or passkey Session. The code is returned once. */
export async function issueActivationCode(input, { db = prisma, viewer, staff, env = process.env, now = new Date() } = {}) {
  const { businessId, personId } = zTarget.parse(input)
  requirePinPepper(env)
  const business = await assertPinOwner(db, viewer, businessId)
  const refusal = await codeRefusal(db, business.id, personId, staff)
  if (refusal) throw refusal
  const expiresAt = new Date(now.getTime() + ACTIVATION_CODE_MINUTES * 60_000)
  // An expired code frees its value, so it can never collide with a new one.
  await db.staffPinActivation.deleteMany({ where: { expiresAt: { lte: now } } })
  for (let attempt = 0; ; attempt += 1) {
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0')
    const data = { codeHash: codeHashOf(business.id, code, env), expiresAt, failedAttempts: 0, issuedByPersonId: viewer.principal.id }
    try {
      await db.$transaction(async (tx) => {
        await tx.staffPinActivation.upsert({
          where: { businessId_personId: { businessId: business.id, personId } },
          create: { businessId: business.id, personId, ...data },
          update: data,
        })
        await recordAudit(tx, {
          entityType: 'PERSON', entityId: personId, action: 'PIN_ACTIVATION_CODE_ISSUED', actorId: viewer.principal.id,
          payload: { businessId: business.id }, tenantId: business.tenantId, businessId: business.id,
        })
      })
      return { personId, code, expiresAt }
    } catch (error) {
      // Another person of this Business already holds the same eight digits.
      if (error?.code !== 'P2002' || attempt >= 2) throw error
    }
  }
}

/** Every wrong code counts against every code still live on this Business. */
async function recordWrongCode(db, device, { now }) {
  const live = { businessId: device.businessId, codeHash: { not: null }, expiresAt: { gt: now } }
  await db.staffPinActivation.updateMany({ where: live, data: { failedAttempts: { increment: 1 } } })
  await db.staffPinActivation.updateMany({
    where: { ...live, failedAttempts: { gte: ACTIVATION_CODE_ATTEMPTS } }, data: { codeHash: null },
  })
  await recordDeviceFailure(db, device, { now })
  await recordAudit(db, {
    entityType: 'CLOCK_DEVICE', entityId: device.id, action: 'CLOCK_CODE_FAILED', actorType: 'SYSTEM', actorId: null,
    payload: { businessId: device.businessId }, tenantId: device.tenantId, businessId: device.businessId,
  })
}

/** On an enrolled tablet: the person uses the code once and chooses their PIN. */
export async function activateClockPin(device, input, { db = prisma, staff, env = process.env, now = new Date() } = {}) {
  requirePinPepper(env)
  const { code, pin, pinConfirm } = zActivate.parse(input)
  if (pin !== pinConfirm) throw clockFailure(400, 'PIN_CONFIRM_MISMATCH')
  assertPinAcceptable(pin)
  const businessId = device.businessId
  const invalid = () => clockFailure(401, 'ACTIVATION_CODE_INVALID')

  await reserveDeviceAttempt(db, device, { now })
  const codeHash = codeHashOf(businessId, code, env)
  const row = await db.staffPinActivation.findUnique({ where: { codeHash } })
  if (!row || row.businessId !== businessId || row.expiresAt <= now || row.failedAttempts >= ACTIVATION_CODE_ATTEMPTS) {
    await recordWrongCode(db, device, { now })
    throw invalid()
  }
  // The conditions of issue, again: any of them may have changed since.
  if (!(await isOwnerNow(db, row.issuedByPersonId, businessId)) || await codeRefusal(db, businessId, row.personId, staff)) {
    await db.staffPinActivation.deleteMany({ where: { id: row.id } })
    await releaseDeviceAttempt(db, device)
    throw invalid()
  }
  const { personId, issuedByPersonId } = row
  const pinHash = hashStaffPin(pin, { businessId, personId }, { env })
  await db.$transaction(async (tx) => {
    const claimed = await tx.staffPinActivation.deleteMany({ where: { id: row.id, codeHash } })
    if (claimed.count !== 1) throw invalid()
    const values = { pinHash, setByPersonId: issuedByPersonId, clockOnly: true, failedAttempts: 0 }
    await tx.staffPosPin.upsert({
      where: { businessId_personId: { businessId, personId } },
      create: { businessId, personId, ...values },
      update: { ...values, version: { increment: 1 } },
    })
    await recordAudit(tx, {
      entityType: 'PERSON', entityId: personId, action: 'PIN_SET', actorId: personId,
      payload: { businessId, self: true, clockOnly: true, clockDeviceId: device.id, issuedByPersonId },
      tenantId: device.tenantId, businessId,
    })
  })
  await releaseDeviceAttempt(db, device)
  const person = await db.person.findUnique({ where: { id: personId }, select: { displayName: true } })
  return { displayName: person.displayName }
}

/**
 * The PIN row of this person when it may still record time, or null. A PIN that
 * outlived its authority is deleted here, at use and at listing.
 */
async function currentClockPin(db, businessId, personId, pinRow, { active }) {
  if (!pinRow) return null
  if (!active) {
    // A cashier's POS PIN stays under ADR-127; it just cannot record time.
    if (pinRow.clockOnly) await db.staffPosPin.deleteMany({ where: { id: pinRow.id } })
    return null
  }
  if (!(await isPinCurrent(db, pinRow, await isOwnerNow(db, personId, businessId)))) {
    await db.staffPosPin.deleteMany({ where: { id: pinRow.id } })
    return null
  }
  return pinRow
}

/**
 * Check the PIN of `personId` for one punch on `device`. Creates no Session and
 * grants nothing. Every try is reserved before the PIN is compared.
 */
export async function verifyClockPin(device, input, { db = prisma, staff, env = process.env, now = new Date() } = {}) {
  requirePinPepper(env)
  const { personId, pin } = zCheck.parse(input)
  const businessId = device.businessId
  await reserveDeviceAttempt(db, device, { now })

  const recordWrongPin = () => recordAudit(db, {
    entityType: 'PERSON', entityId: personId, action: 'PIN_ATTEMPT_FAILED', actorType: 'SYSTEM', actorId: null,
    payload: { businessId, clockDeviceId: device.id }, tenantId: device.tenantId, businessId,
  })

  const [person, active, stored] = await Promise.all([
    enabledPerson(db, personId),
    staff.isActive(db, businessId, personId),
    db.staffPosPin.findUnique({ where: { businessId_personId: { businessId, personId } } }),
  ])
  const pinRow = await currentClockPin(db, businessId, personId, stored, { active: Boolean(person) && active })
  if (!pinRow) {
    await recordWrongPin()
    await recordDeviceFailure(db, device, { now })
    throw clockFailure(401, 'PIN_INVALID')
  }

  const day = clockDayKey(now)
  await db.staffPosPin.updateMany({
    where: { id: pinRow.id, OR: [{ clockDayKey: null }, { clockDayKey: { not: day } }] },
    data: { clockDayKey: day, clockDayFailures: 0 },
  })
  const reserved = await db.staffPosPin.updateMany({
    where: { id: pinRow.id, failedAttempts: { lt: PIN_MAX_ATTEMPTS }, clockDayFailures: { lt: CLOCK_DAILY_FAILURES } },
    data: { failedAttempts: { increment: 1 }, clockDayFailures: { increment: 1 } },
  })
  if (reserved.count !== 1) {
    await cancelDeviceAttempt(db, device)
    throw clockFailure(429, 'PIN_BLOCKED')
  }

  if (!verifyStaffPin(pin, pinRow.pinHash, { businessId, personId }, { env })) {
    await recordWrongPin()
    await recordDeviceFailure(db, device, { now })
    const fresh = await db.staffPosPin.findUnique({ where: { id: pinRow.id }, select: { failedAttempts: true, clockDayFailures: true } })
    if (fresh && (fresh.failedAttempts >= PIN_MAX_ATTEMPTS || fresh.clockDayFailures >= CLOCK_DAILY_FAILURES)) {
      await recordAudit(db, {
        entityType: 'PERSON', entityId: personId, action: 'PIN_BLOCKED', actorType: 'SYSTEM', actorId: null,
        payload: { businessId, clockDeviceId: device.id }, tenantId: device.tenantId, businessId,
      })
    }
    throw clockFailure(401, 'PIN_INVALID')
  }

  await db.staffPosPin.updateMany({ where: { id: pinRow.id }, data: { failedAttempts: 0 } })
  await db.staffPosPin.updateMany({ where: { id: pinRow.id, clockDayFailures: { gt: 0 } }, data: { clockDayFailures: { decrement: 1 } } })
  await releaseDeviceAttempt(db, device)
  return { person }
}

/** OWNER on a password or passkey Session: lift both the five-try and daily block. */
export async function clearClockPinBlock(input, { db = prisma, viewer } = {}) {
  const { businessId, personId } = zTarget.parse(input)
  const business = await assertPinOwner(db, viewer, businessId)
  const written = await db.staffPosPin.updateMany({
    where: { businessId: business.id, personId }, data: { failedAttempts: 0, clockDayFailures: 0 },
  })
  if (!written.count) throw clockFailure(404, 'NOT_FOUND')
  await recordAudit(db, {
    entityType: 'PERSON', entityId: personId, action: 'PIN_BLOCK_CLEARED', actorId: viewer.principal.id,
    payload: { businessId: business.id }, tenantId: business.tenantId, businessId: business.id,
  })
  return { personId, cleared: true }
}

/** The OWNER's table: who can clock, who is blocked and who needs a new code. */
export async function listClockPinPeople(businessId, { db = prisma, viewer, staff, now = new Date() } = {}) {
  const business = await assertPinOwner(db, viewer, businessId)
  const members = await staff.list(db, business.id)
  const [pins, codes] = await Promise.all([
    db.staffPosPin.findMany({ where: { businessId: business.id } }),
    db.staffPinActivation.findMany({ where: { businessId: business.id, codeHash: { not: null }, expiresAt: { gt: now } } }),
  ])
  const active = new Set(members.map((person) => person.id))
  const gone = pins.filter((pin) => pin.clockOnly && !active.has(pin.personId)).map((pin) => pin.id)
  if (gone.length) await db.staffPosPin.deleteMany({ where: { id: { in: gone } } })
  const pinByPerson = new Map(pins.map((pin) => [pin.personId, pin]))
  const codeByPerson = new Map(codes.map((row) => [row.personId, row.expiresAt]))
  const day = clockDayKey(now)

  const people = []
  for (const { id: personId, displayName } of members) {
    const pinRow = await currentClockPin(db, business.id, personId, pinByPerson.get(personId), { active: true })
    const blocked = pinRow && (pinRow.failedAttempts >= PIN_MAX_ATTEMPTS
      || (pinRow.clockDayKey === day && pinRow.clockDayFailures >= CLOCK_DAILY_FAILURES))
    const login = await hasLogin(db, personId)
    const codeExpiresAt = codeByPerson.get(personId) ?? null
    people.push({
      personId, displayName, hasLogin: login,
      pin: !pinRow ? 'NONE' : blocked ? 'BLOCKED' : 'READY',
      clockOnly: pinRow?.clockOnly ?? null,
      codeExpiresAt,
      needsCode: !pinRow && !(await codeRefusal(db, business.id, personId, staff)),
    })
  }
  people.sort((a, b) => a.displayName.localeCompare(b.displayName, 'th'))
  return { businessId: business.id, people }
}

/**
 * The person is no longer active staff of this Business: their clock-only PIN and
 * any pending code go with it. The caller decides that they are not.
 */
export async function dropClockPins(db, { businessId, personId }) {
  await db.staffPosPin.deleteMany({ where: { businessId, personId, clockOnly: true } })
  await db.staffPinActivation.deleteMany({ where: { businessId, personId } })
}
