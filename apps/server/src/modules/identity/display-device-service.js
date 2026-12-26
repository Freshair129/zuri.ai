// @req FR-310 — a queue display pairs with a short one-time code and then holds
//   a revocable, Branch-scoped token. Only hashes of the code and the token are
//   stored. The device token reaches nothing but the queue numbers of its Branch.
// @spec ADR-130; SEC-001; SEC-006
// @tested tests/integration/fr310-walk-in-queue.test.js
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { z } from 'zod'
import prisma from '@/lib/db'
import { businessHasCapability } from '@/lib/business-capabilities'
import { BOOKING_RESOURCE_WRITE_PERMISSION } from '@/modules/identity/rbac'
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { consumeRateLimit, passwordLoginClientAddress } from './rate-limit'

export const PAIRING_CODE_MINUTES = 10
// Per address and for the whole installation, per 10 minutes.
export const DISPLAY_RATE_LIMITS = Object.freeze({
  pairAddress: { limit: 10, windowSeconds: 600 },
  pairAll: { limit: 100, windowSeconds: 600 },
  badTokenAddress: { limit: 60, windowSeconds: 600 },
})

const sha = (value) => createHash('sha256').update(value, 'utf8').digest('hex')
const failure = (status, message) => Object.assign(new Error(message), { status })
const actor = (viewer) => viewer?.principal?.id ?? null

const zCreate = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  name: z.string().trim().min(1).max(60),
}).strict()
const zPair = z.object({ code: z.string().regex(/^\d{8}$/) }).strict()

const access = (db, viewer, businessId) =>
  assertModuleAccess(db, viewer, businessId, { module: 'walkInQueue', permission: BOOKING_RESOURCE_WRITE_PERMISSION })

function addressKey(prefix, headers) {
  let address = null
  try { address = headers ? passwordLoginClientAddress(headers) : null } catch { address = null }
  return `${prefix}:${sha(address || 'unknown')}`
}

function deviceView(device, now) {
  const state = device.revokedAt ? 'REVOKED'
    : device.tokenHash ? 'PAIRED'
      : device.pairingExpiresAt && device.pairingExpiresAt > now ? 'PENDING' : 'EXPIRED'
  return {
    id: device.id, name: device.name, branchId: device.branchId, state,
    lastSeenAt: device.lastSeenAt, createdAt: device.createdAt, version: device.version,
  }
}

function audit(tx, viewer, device, action) {
  return recordAudit(tx, {
    entityType: 'DISPLAY_DEVICE', entityId: device.id, action, payload: { name: device.name },
    actorId: actor(viewer), tenantId: device.tenantId, businessId: device.businessId,
  })
}

/** A new display and its pairing code. The code is shown once and never stored. */
export async function createDisplayDevice(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zCreate.parse(input)
  const business = await access(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  const pairingCode = String(randomInt(0, 100_000_000)).padStart(8, '0')
  const pairingExpiresAt = new Date(now.getTime() + PAIRING_CODE_MINUTES * 60_000)
  // An expired code frees its value, so it can never collide with a new one.
  await db.displayDevice.updateMany({
    where: { pairingExpiresAt: { lte: now } }, data: { pairingCodeHash: null },
  })
  const device = await db.$transaction(async (tx) => {
    const created = await tx.displayDevice.create({
      data: { ...scope, name: data.name, pairingCodeHash: sha(pairingCode), pairingExpiresAt },
    })
    await audit(tx, viewer, created, 'CREATED')
    return created
  })
  return { device: deviceView(device, now), pairingCode, pairingExpiresAt }
}

export async function listDisplayDevices({ businessId, branchId }, { db = prisma, viewer, now = new Date() } = {}) {
  const business = await access(db, viewer, businessId)
  const scope = await loadBranch(db, business, branchId)
  const rows = await db.displayDevice.findMany({ where: scope, orderBy: { createdAt: 'desc' } })
  return rows.map((row) => deviceView(row, now))
}

export async function revokeDisplayDevice(deviceId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version } = z.object({ version: z.number().int().positive() }).strict().parse(input)
  const device = await db.displayDevice.findUnique({ where: { id: String(deviceId) } })
  if (!device) throw failure(404, 'Display not found')
  // Revoking stays possible while the module is off: it only takes access away.
  await assertModuleAccess(db, viewer, device.businessId, {
    module: ['walkInQueue', 'reservations', 'tableService'], permission: BOOKING_RESOURCE_WRITE_PERMISSION,
  })
  return db.$transaction(async (tx) => {
    const written = await tx.displayDevice.updateMany({
      where: { id: device.id, version },
      data: { revokedAt: now, tokenHash: null, pairingCodeHash: null, version: { increment: 1 } },
    })
    if (written.count !== 1) throw failure(409, 'DISPLAY_CHANGED')
    await audit(tx, viewer, device, 'REVOKED')
    return deviceView(await tx.displayDevice.findUnique({ where: { id: device.id } }), now)
  })
}

/** Unauthenticated: exchange a live code for the device token, once. */
export async function pairDisplayDevice(input, { db = prisma, headers, now = new Date() } = {}) {
  await consumeRateLimit({ key: addressKey('DISPLAY_PAIR:ADDRESS', headers), ...DISPLAY_RATE_LIMITS.pairAddress, db, now: () => now })
  await consumeRateLimit({ key: 'DISPLAY_PAIR:ALL', ...DISPLAY_RATE_LIMITS.pairAll, db, now: () => now })
  const refused = () => failure(401, 'PAIRING_CODE_INVALID')
  const parsed = zPair.safeParse(input)
  if (!parsed.success) throw refused()
  const pairingCodeHash = sha(parsed.data.code)
  const token = randomBytes(32).toString('base64url')
  return db.$transaction(async (tx) => {
    const device = await tx.displayDevice.findUnique({ where: { pairingCodeHash } })
    if (!device || device.revokedAt || !device.pairingExpiresAt || device.pairingExpiresAt <= now) throw refused()
    const written = await tx.displayDevice.updateMany({
      where: { id: device.id, pairingCodeHash },
      data: { tokenHash: sha(token), pairingCodeHash: null, pairingExpiresAt: null, lastSeenAt: now, version: { increment: 1 } },
    })
    if (written.count !== 1) throw refused()
    await audit(tx, null, device, 'PAIRED')
    return { token }
  })
}

/**
 * @returns the `{ tenantId, businessId, branchId }` a device token is bound to;
 *   401 for an unknown or revoked token, 409 when the module is off.
 */
export async function authenticateDisplayDevice(token, { db = prisma, headers, now = new Date() } = {}) {
  const device = typeof token === 'string' && token.length >= 32 && token.length <= 128
    ? await db.displayDevice.findUnique({ where: { tokenHash: sha(token) } })
    : null
  if (!device || device.revokedAt) {
    // Only failures are counted, so a paired screen is never slowed by a guesser.
    await consumeRateLimit({ key: addressKey('DISPLAY_TOKEN:ADDRESS', headers), ...DISPLAY_RATE_LIMITS.badTokenAddress, db, now: () => now })
    throw failure(401, 'DISPLAY_NOT_PAIRED')
  }
  const business = await db.business.findUnique({ where: { id: device.businessId }, select: { capabilitiesJson: true } })
  if (!business || !businessHasCapability(business, 'walkInQueue')) throw failure(409, 'MODULE_DISABLED')
  if (!device.lastSeenAt || now - device.lastSeenAt > 60_000) {
    await db.displayDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } })
  }
  return { tenantId: device.tenantId, businessId: device.businessId, branchId: device.branchId }
}
