// @req FR-316 — the only writer of TimePunch: manager entry on behalf with a
//   reason. Rows are never changed; a correction names the row it replaces. A
//   manager does not record their own time (an OWNER does). A tablet punch
//   with a clock PIN is written by clock-service.js, under the same rules.
// @spec ADR-132; BR-001; SEC-001
// @tested tests/integration/fr316-manager-punch.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { TIME_PUNCH_TYPES } from '@/lib/validation/enums'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { ownsBusiness } from '@/modules/identity/viewer-authority'
import { effectivePunches, punchSequenceError } from '../domain/status'
import { assertShiftManager, personOf, shiftError } from './shift-access'
import { inShiftTransaction, lockPeople } from './transaction'

const zPunch = z.object({
  businessId: z.string().min(1),
  shiftId: z.string().min(1),
  type: z.enum(TIME_PUNCH_TYPES),
  at: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  reason: z.string().trim().min(1).max(500),
  replacesId: z.string().min(1).nullable().optional(),
  requestKey: z.string().min(8).max(64),
}).strict()

// A punch may sit this far outside its shift; anything further is a mistake.
const SLACK = 24 * 60 * 60_000
const CLOCK_SKEW = 60_000

export async function recordManagerPunch(input, { db = prisma, viewer, now = new Date() } = {}) {
  const data = zPunch.parse(input)
  const business = await assertShiftManager(db, viewer, data.businessId)
  const shift = await db.shift.findUnique({ where: { id: data.shiftId } })
  if (!shift || shift.businessId !== business.id) throw shiftError(404, 'Shift not found')
  if (shift.status !== 'PUBLISHED' || !shift.personId) throw shiftError(409, 'SHIFT_NOT_PUNCHABLE')
  if (shift.personId === personOf(viewer) && !ownsBusiness(viewer, business.id)) throw shiftError(403, 'OWN_TIME')
  if (+data.at > +now + CLOCK_SKEW || +data.at < +shift.startAt - SLACK || +data.at > +shift.endAt + SLACK) {
    throw shiftError(422, 'PUNCH_TIME_INVALID')
  }
  const scope = { tenantId: business.tenantId, businessId: business.id, branchId: shift.branchId }
  return inShiftTransaction(db, async (tx) => {
    await lockPeople(tx, scope, [shift.personId])
    const repeated = await tx.timePunch.findUnique({ where: { businessId_requestKey: { businessId: business.id, requestKey: data.requestKey } } })
    if (repeated) {
      if (repeated.shiftId !== shift.id || repeated.type !== data.type) throw shiftError(409, 'REQUEST_KEY_REUSED')
      return repeated
    }
    const existing = await tx.timePunch.findMany({ where: { shiftId: shift.id } })
    if (data.replacesId) {
      if (!existing.some((row) => row.id === data.replacesId)) throw shiftError(422, 'PUNCH_NOT_FOUND')
      if (!effectivePunches(existing).some((row) => row.id === data.replacesId)) throw shiftError(409, 'PUNCH_ALREADY_CORRECTED')
    }
    const row = {
      ...scope, shiftId: shift.id, employmentId: shift.employmentId, personId: shift.personId, type: data.type, at: data.at,
      method: 'MANAGER', reason: data.reason, recordedByPersonId: personOf(viewer), replacesId: data.replacesId ?? null,
      requestKey: data.requestKey,
    }
    const problem = punchSequenceError([...existing, row])
    if (problem) throw shiftError(409, 'PUNCH_SEQUENCE', [problem])
    const created = await tx.timePunch.create({ data: row })
    await recordAudit(tx, {
      entityType: 'TIME_PUNCH', entityId: created.id, action: data.replacesId ? 'CORRECTED' : 'RECORDED',
      actorId: personOf(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
      payload: { shiftId: shift.id, personId: shift.personId, type: data.type, at: data.at, replacesId: row.replacesId },
      reason: data.reason,
    })
    return created
  })
}
