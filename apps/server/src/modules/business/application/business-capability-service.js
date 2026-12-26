// @req FR-169 — the only writer of Business.capabilitiesJson. An OWNER of the
//   target Business turns one named capability on or off; everything else
//   about the Business is untouched, and the write is one versioned,
//   audited transaction (BR-001, SEC-003) — the same shape as every other
//   Business-scoped mutation in this application layer
//   (business-strategy-mutation-service.js).
// @req FR-308 — a module that is not built cannot be turned on, one with open
//   work cannot be turned off, and the restaurant preset applies in one
//   audited transaction. A preset only turns modules on; it moves no data and
//   grants no permission.
// @spec BR-001, SEC-003, ADR-069, ADR-130
// @tested tests/integration/fr169-business-capability.test.js,
//   tests/integration/fr308-restaurant-modules.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { ownsBusiness } from '@/modules/identity/viewer-authority'
import {
  BUSINESS_CAPABILITIES, BUSINESS_CAPABILITY_KEYS, BUSINESS_PRESETS, businessHasCapability, parseCapabilities,
} from '@/lib/business-capabilities'
import { countOpenModuleWork } from '@/modules/booking/application/open-module-work'
import { revokeClockDevicesOfBusiness } from '@/modules/identity/clock-device-service'
import { recordAudit } from '@/modules/project-manager/application/audit'

function badRequest(message) {
  const error = new Error(message)
  error.status = 400
  return error
}

function notFound(message) {
  const error = new Error(message)
  error.status = 404
  return error
}

function conflict(message) {
  const error = new Error(message)
  error.status = 409
  return error
}

// Same idiom as business-strategy-mutation-service.js: role === 'OWNER' is a
// global per-principal label, so it is paired with ownsBusiness(viewer, id) —
// the actual per-Business grant — never used alone.
function requireOwner(viewer) {
  if (viewer?.role !== 'OWNER') throw badRequest('OWNER role required')
}

export const zCapabilityUpdate = z.object({
  version: z.number().int().positive(),
  capability: z.enum(BUSINESS_CAPABILITY_KEYS),
  enabled: z.boolean(),
}).strict()

export const zPresetApply = z.object({
  version: z.number().int().positive(),
  preset: z.enum(Object.keys(BUSINESS_PRESETS)),
}).strict()

function assertBuilt(keys) {
  if (keys.some((key) => !BUSINESS_CAPABILITIES[key].built)) throw conflict('MODULE_NOT_BUILT')
}

async function loadOwned(db, viewer, businessId, version) {
  const existing = await db.business.findUnique({ where: { id: businessId } })
  if (!existing) throw notFound('Business not found')
  if (!ownsBusiness(viewer, businessId)) throw badRequest('Business access denied (not owned)')
  if (existing.version !== version) throw conflict('Business has changed since you loaded it')
  return existing
}

/** Version compare-and-set on the whole capability column, inside `tx`. */
async function writeCapabilities(tx, existing, next) {
  const written = await tx.business.updateMany({
    where: { id: existing.id, version: existing.version },
    data: { capabilitiesJson: JSON.stringify(next), version: { increment: 1 } },
  })
  if (written.count !== 1) throw conflict('Business has changed since you loaded it')
  return tx.business.findUnique({ where: { id: existing.id } })
}

function serialize(business) {
  const capabilities = parseCapabilities(business.capabilitiesJson)
  return {
    id: business.id,
    version: business.version,
    capabilities: Object.fromEntries(
      BUSINESS_CAPABILITY_KEYS.map((key) => [key, businessHasCapability(capabilities, key)]),
    ),
  }
}

/**
 * Turn one capability on or off for a Business, under expected-version
 * compare-and-set. `capabilitiesJson` is read-modify-written whole (never a
 * partial JSON patch at the database level), so two concurrent toggles of
 * *different* capabilities still collide on `version` rather than silently
 * clobbering each other — the same reason every CAS write in this codebase
 * updates the whole row.
 */
export async function updateBusinessCapability(businessId, input, { db = prisma, viewer } = {}) {
  requireOwner(viewer)
  const data = zCapabilityUpdate.parse(input)

  const existing = await loadOwned(db, viewer, businessId, data.version)

  const current = parseCapabilities(existing.capabilitiesJson)
  const before = businessHasCapability(current, data.capability)
  if (before === data.enabled) {
    // No-op patch: nothing to bump or audit (same rule as updateGoal's empty patch).
    return serialize(existing)
  }
  if (data.enabled) assertBuilt([data.capability])
  const next = { ...current, [data.capability]: data.enabled }

  const updated = await db.$transaction(async (tx) => {
    const business = await writeCapabilities(tx, existing, next)
    // Counted after the write so the Business row is already locked.
    if (!data.enabled && await countOpenModuleWork(tx, businessId, data.capability)) throw conflict('MODULE_HAS_OPEN_WORK')
    // @req FR-316 — turning shifts off revokes every clock tablet.
    if (data.capability === 'shifts' && !data.enabled) {
      await revokeClockDevicesOfBusiness(tx, businessId, { actorId: viewer?.principal?.id ?? null })
    }
    await recordAudit(tx, {
      entityType: 'BUSINESS',
      entityId: businessId,
      action: 'CAPABILITY_CHANGED',
      payload: { capability: data.capability, from: before, to: data.enabled },
      actorId: viewer?.id ?? null,
    })
    return business
  })

  return serialize(updated)
}

/** @req FR-308 — turn on every module of a business-type preset, all or none. */
export async function applyBusinessPreset(businessId, input, { db = prisma, viewer } = {}) {
  requireOwner(viewer)
  const data = zPresetApply.parse(input)
  const existing = await loadOwned(db, viewer, businessId, data.version)
  const current = parseCapabilities(existing.capabilitiesJson)
  const modules = BUSINESS_PRESETS[data.preset]
  const turningOn = modules.filter((key) => !businessHasCapability(current, key))
  if (!turningOn.length) return serialize(existing)
  assertBuilt(turningOn)
  const next = { ...current, ...Object.fromEntries(turningOn.map((key) => [key, true])) }

  const updated = await db.$transaction(async (tx) => {
    const business = await writeCapabilities(tx, existing, next)
    await recordAudit(tx, {
      entityType: 'BUSINESS',
      entityId: businessId,
      action: 'PRESET_APPLIED',
      payload: { preset: data.preset, enabled: turningOn },
      actorId: viewer?.id ?? null,
    })
    return business
  })

  return serialize(updated)
}
