// @req FR-316 — an enrolled venue clock tablet: an OWNER on a password or passkey
//   Session enrolls, lists and revokes it. It holds a random token of which only
//   the hash is stored, and the token reaches nothing but the clock routes.
// @spec ADR-132; docs/architecture/staff-shifts/clock-pin-proposal.md §1, §4; SEC-001; SEC-006
// @tested tests/integration/fr316-clock-pin.test.js
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import prisma from '@/lib/db'
import { businessHasCapability } from '@/lib/business-capabilities'
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { assertDomainVisible } from './viewer-domains'
import { isOwnerNow } from './counter-authority'
import { consumeRateLimit, passwordLoginClientAddress } from './rate-limit'
import { SHIFTS_MANAGE_PERMISSION } from './rbac'

export const CLOCK_DEVICE_COOKIE = 'zuri_clock_device'
export const CLOCK_DEVICE_COOKIE_PATH = '/api/clock'
// The longest a browser keeps a cookie; renewed each time the tablet lists names.
export const CLOCK_DEVICE_COOKIE_SECONDS = 400 * 24 * 60 * 60
export const CLOCK_DEVICE_LIMITS = Object.freeze({ consecutive: 10, pauseMinutes: 15, daily: 30 })
const BAD_TOKEN_LIMIT = { limit: 60, windowSeconds: 600 }

const sha = (value) => createHash('sha256').update(value, 'utf8').digest('hex')
export const clockFailure = (status, code, details = {}) => Object.assign(new Error(code), { status, code, ...details })
const notFound = () => clockFailure(404, 'NOT_FOUND')

/** The calendar day the daily limits count in. */
export const clockDayKey = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now)

export function clockDeviceCookie(token) {
  return {
    name: CLOCK_DEVICE_COOKIE,
    value: token,
    options: {
      httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
      path: CLOCK_DEVICE_COOKIE_PATH, maxAge: CLOCK_DEVICE_COOKIE_SECONDS,
    },
  }
}

const zEnroll = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  name: z.string().trim().min(1).max(60),
}).strict()
const zRevoke = z.object({ version: z.number().int().positive() }).strict()

/**
 * The Business, only for someone who is its OWNER by Membership. A superadmin or
 * platform grant does not count, the same rule as for POS PINs (ADR-127).
 */
export async function assertClockOwner(db, viewer, businessId, { moduleRequired = true } = {}) {
  const personId = viewer?.principal?.id
  if (!personId || typeof businessId !== 'string' || !businessId || !(await isOwnerNow(db, personId, businessId))) throw notFound()
  // Staff names and PIN state are people data.
  assertDomainVisible(viewer, businessId, 'people')
  if (moduleRequired) return assertModuleAccess(db, viewer, businessId, { module: 'shifts', permission: SHIFTS_MANAGE_PERMISSION })
  const business = await db.business.findUnique({ where: { id: businessId }, select: { id: true, tenantId: true, capabilitiesJson: true } })
  if (!business) throw notFound()
  return business
}

const view = (device) => ({
  id: device.id, name: device.name, branchId: device.branchId, version: device.version,
  state: device.revokedAt ? 'REVOKED' : 'ACTIVE', revokeReason: device.revokeReason,
  lastSeenAt: device.lastSeenAt, pausedUntil: device.pausedUntil, createdAt: device.createdAt,
})

function audit(tx, device, action, actorId, payload = {}) {
  return recordAudit(tx, {
    entityType: 'CLOCK_DEVICE', entityId: device.id, action, payload: { name: device.name, ...payload }, actorId,
    ...(actorId ? {} : { actorType: 'SYSTEM' }), tenantId: device.tenantId, businessId: device.businessId,
  })
}

/** Enroll the tablet the OWNER is holding. The token is returned once, for its cookie. */
export async function enrollClockDevice(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zEnroll.parse(input)
  const business = await assertClockOwner(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const token = randomBytes(32).toString('base64url')
  const device = await db.$transaction(async (tx) => {
    const created = await tx.clockDevice.create({
      data: { ...scope, name: data.name, tokenHash: sha(token), enrolledByPersonId: viewer.principal.id, lastSeenAt: now },
    })
    await audit(tx, created, 'ENROLLED', viewer.principal.id)
    return created
  })
  return { device: view(device), token }
}

export async function listClockDevices({ businessId } = {}, { db = prisma, viewer } = {}) {
  const business = await assertClockOwner(db, viewer, businessId, { moduleRequired: false })
  const rows = await db.clockDevice.findMany({ where: { businessId: business.id }, orderBy: { createdAt: 'desc' } })
  return { devices: rows.map(view) }
}

/** Stays possible while the module is off: it only takes access away. */
export async function revokeClockDevice(deviceId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version } = zRevoke.parse(input)
  const device = await db.clockDevice.findUnique({ where: { id: String(deviceId) } })
  if (!device) throw notFound()
  await assertClockOwner(db, viewer, device.businessId, { moduleRequired: false })
  return db.$transaction(async (tx) => {
    const written = await tx.clockDevice.updateMany({
      where: { id: device.id, version, revokedAt: null },
      data: { revokedAt: now, revokeReason: 'OWNER', tokenHash: null, version: { increment: 1 } },
    })
    if (written.count !== 1) throw clockFailure(409, 'CLOCK_DEVICE_CHANGED')
    await audit(tx, device, 'REVOKED', viewer.principal.id, { reason: 'OWNER' })
    return view(await tx.clockDevice.findUnique({ where: { id: device.id } }))
  })
}

/** Turning the module off takes every tablet of the Business with it. */
export async function revokeClockDevicesOfBusiness(db, businessId, { actorId = null, now = new Date() } = {}) {
  const devices = await db.clockDevice.findMany({ where: { businessId, revokedAt: null } })
  for (const device of devices) {
    await db.clockDevice.update({
      where: { id: device.id },
      data: { revokedAt: now, revokeReason: 'MODULE_DISABLED', tokenHash: null, version: { increment: 1 } },
    })
    await audit(db, device, 'REVOKED', actorId, { reason: 'MODULE_DISABLED' })
  }
}

/**
 * @returns the device row a token belongs to; 401 for an unknown or revoked
 *   token, 409 when the module is off.
 */
export async function authenticateClockDevice(token, { db = prisma, headers, now = new Date() } = {}) {
  const device = typeof token === 'string' && token.length >= 32 && token.length <= 128
    ? await db.clockDevice.findUnique({ where: { tokenHash: sha(token) } })
    : null
  if (!device || device.revokedAt) {
    let address = null
    try { address = headers ? passwordLoginClientAddress(headers) : null } catch { address = null }
    // Only failures are counted, so an enrolled tablet is never slowed by a guesser.
    await consumeRateLimit({ key: `CLOCK_TOKEN:ADDRESS:${sha(address || 'unknown')}`, ...BAD_TOKEN_LIMIT, db, now: () => now })
    throw clockFailure(401, 'CLOCK_NOT_ENROLLED')
  }
  const business = await db.business.findUnique({ where: { id: device.businessId }, select: { capabilitiesJson: true } })
  if (!business || !businessHasCapability(business, 'shifts')) throw clockFailure(409, 'MODULE_DISABLED')
  if (!device.lastSeenAt || now - device.lastSeenAt > 60_000) {
    await db.clockDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } })
  }
  return device
}

/**
 * Take one of the tablet's tries before anything is checked, so concurrent
 * guesses cannot exceed the limits. Settle it with `releaseDeviceAttempt` or
 * `recordDeviceFailure`.
 */
export async function reserveDeviceAttempt(db, device, { now }) {
  const day = clockDayKey(now)
  await db.clockDevice.updateMany({
    where: { id: device.id, OR: [{ dayKey: null }, { dayKey: { not: day } }] },
    data: { dayKey: day, dayFailures: 0 },
  })
  const reserved = await db.clockDevice.updateMany({
    where: {
      id: device.id, revokedAt: null,
      failStreak: { lt: CLOCK_DEVICE_LIMITS.consecutive }, dayFailures: { lt: CLOCK_DEVICE_LIMITS.daily },
      OR: [{ pausedUntil: null }, { pausedUntil: { lte: now } }],
    },
    data: { failStreak: { increment: 1 }, dayFailures: { increment: 1 } },
  })
  if (reserved.count !== 1) throw clockFailure(429, 'CLOCK_DEVICE_PAUSED')
}

/** A right entry ends the run of failures and gives the reserved try back. */
export async function releaseDeviceAttempt(db, device) {
  await db.clockDevice.updateMany({ where: { id: device.id }, data: { failStreak: 0 } })
  await db.clockDevice.updateMany({ where: { id: device.id, dayFailures: { gt: 0 } }, data: { dayFailures: { decrement: 1 } } })
}

/** Nothing was checked (the person is blocked): give the reserved try back only. */
export async function cancelDeviceAttempt(db, device) {
  await db.clockDevice.updateMany({ where: { id: device.id, failStreak: { gt: 0 } }, data: { failStreak: { decrement: 1 } } })
  await db.clockDevice.updateMany({ where: { id: device.id, dayFailures: { gt: 0 } }, data: { dayFailures: { decrement: 1 } } })
}

/** The reserved try stays spent; pause or revoke the tablet when it was the last. */
export async function recordDeviceFailure(db, device, { now }) {
  const revoked = await db.clockDevice.updateMany({
    where: { id: device.id, revokedAt: null, dayFailures: { gte: CLOCK_DEVICE_LIMITS.daily } },
    data: { revokedAt: now, revokeReason: 'DAILY_FAILURES', tokenHash: null, version: { increment: 1 } },
  })
  if (revoked.count) {
    await audit(db, device, 'REVOKED', null, { reason: 'DAILY_FAILURES' })
    return
  }
  const paused = await db.clockDevice.updateMany({
    where: { id: device.id, revokedAt: null, failStreak: { gte: CLOCK_DEVICE_LIMITS.consecutive } },
    data: { pausedUntil: new Date(now.getTime() + CLOCK_DEVICE_LIMITS.pauseMinutes * 60_000), failStreak: 0 },
  })
  if (paused.count) await audit(db, device, 'PAUSED', null)
}
