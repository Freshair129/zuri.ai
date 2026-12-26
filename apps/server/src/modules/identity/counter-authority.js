// @req FR-301 — who may still stand behind a POS counter and its PINs, and what
// ends when that authority is taken away.
// @spec SDD-115, ADR-127; BR-001; SEC-001
// @tested tests/integration/pos-screen-lock.test.js
import { PIN_ASSURANCE } from './counter-lock'
import { attenuateViewerForPin } from './pin-viewer'
import { resolveViewer } from './resolve-viewer'
import { ownsBusiness } from './viewer-authority'

const revocation = (reason, now) => ({ status: 'REVOKED', revokedAt: now, revokeReason: reason, version: { increment: 1 } })

/** The attenuated viewer this person would get at this counter, or null. */
export async function cashier(db, personId, businessId) {
  const person = await db.person.findUnique({ where: { id: personId }, select: { id: true, displayName: true, accessDisabledAt: true } })
  if (!person || person.accessDisabledAt) return null
  const full = await resolveViewer({ principalId: personId, db })
  const narrow = attenuateViewerForPin(full, businessId)
  const eligible = narrow.visibleDomains.length === 2 && narrow.permissionsByBusinessId[businessId]?.length === 2
  return eligible ? { person, isOwner: ownsBusiness(full, businessId) } : null
}

/** OWNER by Membership: a superadmin or platform grant is not counted. */
export async function isOwnerNow(db, personId, businessId) {
  const person = await db.person.findUnique({ where: { id: personId }, select: { accessDisabledAt: true } })
  if (!person || person.accessDisabledAt) return false
  return ownsBusiness(await resolveViewer({ principalId: personId, db }), businessId)
}

/**
 * Judged at use, so a role writer that forgets to remove a PIN cannot keep it
 * alive: a PIN someone else set dies when its holder is an OWNER (the setter
 * knows it), or when the setter no longer is one.
 */
export async function isPinCurrent(db, pin, holderIsOwner, setters = new Map()) {
  if (pin.setByPersonId === pin.personId) return true
  if (holderIsOwner) return false
  const key = `${pin.setByPersonId}:${pin.businessId}`
  if (!setters.has(key)) setters.set(key, isOwnerNow(db, pin.setByPersonId, pin.businessId))
  return setters.get(key)
}

/** The Businesses one Membership row reaches. */
export async function businessIdsOfGrant(db, { tenantId, businessId }) {
  if (businessId) return [businessId]
  const rows = await db.business.findMany({ where: { tenantId }, select: { id: true } })
  return rows.map((row) => row.id)
}

/** After a role change: delete the PINs that change made stale and end their PIN sessions. */
export async function reconcileCounterPins(db, { personId, businessIds, now = new Date() }) {
  const viewer = await resolveViewer({ principalId: personId, db })
  for (const businessId of businessIds) {
    const stale = await db.staffPosPin.findMany({
      where: ownsBusiness(viewer, businessId)
        ? { businessId, personId, setByPersonId: { not: personId } }
        : { businessId, setByPersonId: personId, personId: { not: personId } },
      select: { id: true, personId: true },
    })
    if (!stale.length) continue
    await db.staffPosPin.deleteMany({ where: { id: { in: stale.map((pin) => pin.id) } } })
    await db.session.updateMany({
      where: { status: 'ACTIVE', assurance: PIN_ASSURANCE, counterBusinessId: businessId, personId: { in: stale.map((pin) => pin.personId) } },
      data: revocation('PIN_REMOVED', now),
    })
  }
}

/**
 * An account's password was reset, so whoever knew it is untrusted: delete its
 * own PINs and those it set for others, and end the PIN sessions of the latter.
 */
export async function dropPinsOfResetAccount(db, { personId, now = new Date() }) {
  const set = await db.staffPosPin.findMany({
    where: { setByPersonId: personId, personId: { not: personId } },
    select: { businessId: true, personId: true },
  })
  await db.staffPosPin.deleteMany({ where: { OR: [{ personId }, { setByPersonId: personId }] } })
  // @req FR-316 — nor does a clock activation code this account issued.
  await db.staffPinActivation.deleteMany({ where: { OR: [{ personId }, { issuedByPersonId: personId }] } })
  for (const pin of set) {
    await db.session.updateMany({
      where: { status: 'ACTIVE', assurance: PIN_ASSURANCE, counterBusinessId: pin.businessId, personId: pin.personId },
      data: revocation('PIN_REMOVED', now),
    })
  }
}

/**
 * A grant was revoked, suspended or narrowed: end the counter sessions of those
 * Businesses that the person holds or anchors, then drop the stale PINs.
 */
export async function endCounterAccess(db, { personId, businessIds, now = new Date() }) {
  await db.session.updateMany({
    where: { status: 'ACTIVE', counterBusinessId: { in: businessIds }, OR: [{ personId }, { counterAnchorPersonId: personId }] },
    data: revocation('COUNTER_ACCESS_CHANGED', now),
  })
  await reconcileCounterPins(db, { personId, businessIds, now })
}
