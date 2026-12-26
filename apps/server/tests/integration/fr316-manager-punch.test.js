// @req FR-316 — manager entry on behalf: reason, order, one punch per request,
//   corrections as new rows, no own-time entry by a non-owner manager. The
//   clock PIN is not built (identity review pending).
// @spec ADR-132
// @tested tests/integration/fr316-manager-punch.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { updateBusinessCapability } from '@/modules/business/application/business-capability-service'
import { createShift, cancelShift, publishShifts, updateShift } from '@/modules/shifts/application/shift-service'
import { recordManagerPunch } from '@/modules/shifts/application/punch-service'
import { getShiftBoard } from '@/modules/shifts/application/board-service'
import { SHIFTS_MANAGE_PERMISSION } from '@/modules/identity/rbac'

const DAY = '2026-12-28'
const at = (hhmm, day = DAY) => new Date(`${day}T${hhmm}:00+07:00`)
const NOW = at('17:30')
const suffix = () => randomUUID().slice(0, 8).toUpperCase()
let tenant, business, branch, owner

beforeAll(async () => {
  const id = suffix()
  const portfolio = await createPortfolio({ name: `FR316 ${id}`, code: `PF-F316-${id}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `FR316 T ${id}`, code: `TNT-F316-${id}` })
  business = await createBusiness({ tenantId: tenant.id, name: `FR316 Biz ${id}`, code: `BUS-F316-${id}` })
  branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `Br ${id}`, code: `BR-F316-${id}` })
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id], visibleDomains: ['people'] })
  await updateBusinessCapability(business.id, { version: business.version, capability: 'shifts', enabled: true }, { viewer: owner })
})

/** A published 09:00-17:00 shift for a new person. */
async function publishedShift() {
  const person = await prisma.person.create({ data: { code: `PER-F316-${suffix()}`, displayName: 'P' } })
  const employment = await prisma.employment.create({ data: { personId: person.id, tenantId: tenant.id, businessId: business.id } })
  const shift = await createShift({ businessId: business.id, branchId: branch.id, workDate: DAY, startTime: '09:00', endTime: '17:00', employmentId: employment.id }, { viewer: owner })
  await publishShifts({ businessId: business.id, branchId: branch.id, from: DAY, to: DAY }, { viewer: owner })
  return { person, shift }
}

const punch = (shift, type, hhmm, extra = {}, viewer = owner) => recordManagerPunch({
  businessId: business.id, shiftId: shift.id, type, at: at(hhmm).toISOString(), reason: 'no tablet yet', requestKey: randomUUID(), ...extra,
}, { viewer, now: NOW })

describe('FR-316 manager punch', () => {
  it('records in order with an audit event and refuses a second clock in', async () => {
    const { shift } = await publishedShift()
    const inn = await punch(shift, 'IN', '09:07')
    expect(inn).toMatchObject({ type: 'IN', method: 'MANAGER', reason: 'no tablet yet' })
    await expect(punch(shift, 'IN', '09:10')).rejects.toMatchObject({ status: 409, message: 'PUNCH_SEQUENCE' })
    await punch(shift, 'BREAK_START', '12:00')
    await expect(punch(shift, 'OUT', '17:00')).rejects.toMatchObject({ status: 409, message: 'PUNCH_SEQUENCE' })
    await punch(shift, 'BREAK_END', '13:00')
    await punch(shift, 'OUT', '17:02')
    expect(await prisma.auditEvent.count({ where: { entityType: 'TIME_PUNCH', entityId: inn.id } })).toBe(1)
  })

  it('produces one punch for a repeated request and for two devices at once', async () => {
    const { shift } = await publishedShift()
    const key = randomUUID()
    const first = await punch(shift, 'IN', '09:00', { requestKey: key })
    const again = await punch(shift, 'IN', '09:00', { requestKey: key })
    expect(again.id).toBe(first.id)

    const second = (await publishedShift()).shift
    await Promise.allSettled([punch(second, 'IN', '09:00'), punch(second, 'IN', '09:00')])
    expect(await prisma.timePunch.count({ where: { shiftId: second.id } })).toBe(1)
  })

  it('corrects by adding a row, never by changing one', async () => {
    const { shift } = await publishedShift()
    const wrong = await punch(shift, 'IN', '09:30')
    const fixed = await punch(shift, 'IN', '09:00', { replacesId: wrong.id, reason: 'entered wrong time' })
    expect(await prisma.timePunch.findUnique({ where: { id: wrong.id } })).toMatchObject({ at: at('09:30') })
    expect(fixed.replacesId).toBe(wrong.id)
    await expect(punch(shift, 'IN', '08:00', { replacesId: wrong.id })).rejects.toMatchObject({ status: 409, message: 'PUNCH_ALREADY_CORRECTED' })
    const board = await getShiftBoard({ businessId: business.id, branchId: branch.id }, { viewer: owner, now: at('10:00') })
    const row = board.current.find((r) => r.shiftId === shift.id)
    expect(row.status).toMatchObject({ code: 'WORKING', lateMinutes: 0 })
    expect(board.unusual.some((u) => u.shiftId === shift.id && u.kind === 'CORRECTED')).toBe(true)
  })

  it('refuses a future time, a draft shift and a missing reason', async () => {
    const { shift } = await publishedShift()
    await expect(punch(shift, 'IN', '18:00')).rejects.toMatchObject({ status: 422, message: 'PUNCH_TIME_INVALID' })
    await expect(punch(shift, 'IN', '09:00', { reason: ' ' })).rejects.toBeTruthy()
    const open = await createShift({ businessId: business.id, branchId: branch.id, workDate: DAY, startTime: '09:00', endTime: '10:00' }, { viewer: owner })
    await expect(punch(open, 'IN', '09:00')).rejects.toMatchObject({ status: 409, message: 'SHIFT_NOT_PUNCHABLE' })
  })

  it('keeps a punched shift from being cancelled or handed to someone else', async () => {
    const { shift } = await publishedShift()
    await punch(shift, 'IN', '09:00')
    const current = await prisma.shift.findUnique({ where: { id: shift.id } })
    await expect(cancelShift(shift.id, { version: current.version }, { viewer: owner })).rejects.toMatchObject({ status: 409, message: 'SHIFT_HAS_PUNCHES' })
    await expect(updateShift(shift.id, { version: current.version, employmentId: null }, { viewer: owner })).rejects.toMatchObject({ status: 409, message: 'SHIFT_HAS_PUNCHES' })
  })

  it('lets a shift manager enter others but not their own time', async () => {
    const mine = await publishedShift()
    const theirs = await publishedShift()
    const manager = makeViewer({
      role: 'MEMBER', visibleBusinessIds: [business.id], visibleDomains: ['people'],
      permissionsByBusinessId: { [business.id]: [SHIFTS_MANAGE_PERMISSION] },
      principal: { id: mine.person.id, code: 'PER-M', displayName: 'Manager' },
    })
    await expect(punch(theirs.shift, 'IN', '09:00', {}, manager)).resolves.toMatchObject({ type: 'IN' })
    await expect(punch(mine.shift, 'IN', '09:00', {}, manager)).rejects.toMatchObject({ status: 403, message: 'OWN_TIME' })
  })
})
