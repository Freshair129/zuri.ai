// @req FR-315 — drafts and publishing, overlap across Branches and concurrent
//   publishes, a copied week, the live board and what staff may read.
// @spec ADR-132; SEC-001
// @tested tests/integration/fr315-shift-schedule.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { updateBusinessCapability } from '@/modules/business/application/business-capability-service'
import { createShiftTemplate, createWorkPosition, getShiftSetup, saveShiftPolicy, setStaffTerm } from '@/modules/shifts/application/setup-service'
import { cancelShift, copyShiftWeek, createShift, listShifts, publishShifts, updateShift } from '@/modules/shifts/application/shift-service'
import { getShiftBoard } from '@/modules/shifts/application/board-service'

const DAY = '2026-12-28' // a Monday
const at = (hhmm, day = DAY) => new Date(`${day}T${hhmm}:00+07:00`)
let tenant, business, owner

const suffix = () => randomUUID().slice(0, 8).toUpperCase()

async function branchOf(name = 'Br') {
  return createBranch({ tenantId: tenant.id, businessId: business.id, name: `${name} ${suffix()}`, code: `BR-F315-${suffix()}` })
}

async function hire(displayName, extra = {}) {
  const person = await prisma.person.create({ data: { code: `PER-F315-${suffix()}`, displayName } })
  const employment = await prisma.employment.create({ data: { personId: person.id, tenantId: tenant.id, businessId: business.id, ...extra } })
  return { person, employment }
}

/** A staff member who can sign in and sees this Business, but manages nothing. */
const staffViewer = (personId) => makeViewer({
  role: 'MEMBER', visibleBusinessIds: [business.id], visibleDomains: ['people'], principal: { id: personId, code: 'PER-S', displayName: 'Staff' },
})

beforeAll(async () => {
  const id = suffix()
  const portfolio = await createPortfolio({ name: `FR315 ${id}`, code: `PF-F315-${id}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `FR315 T ${id}`, code: `TNT-F315-${id}` })
  business = await createBusiness({ tenantId: tenant.id, name: `FR315 Biz ${id}`, code: `BUS-F315-${id}` })
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id], visibleDomains: ['people'] })
  await updateBusinessCapability(business.id, { version: business.version, capability: 'shifts', enabled: true }, { viewer: owner })
})

const draft = (branch, staff, startTime, endTime, extra = {}) => createShift({
  businessId: business.id, branchId: branch.id, workDate: DAY, startTime, endTime,
  employmentId: staff ? staff.employment.id : null, ...extra,
}, { viewer: owner })

const publish = (branch, from = DAY, to = DAY) => publishShifts({ businessId: business.id, branchId: branch.id, from, to }, { viewer: owner })

describe('FR-315 schedule', () => {
  it('drafts in Branch time, across midnight, for the start day', async () => {
    const branch = await branchOf()
    const staff = await hire('Night')
    const shift = await draft(branch, staff, '18:00', '02:00', { breakMinutes: 30 })
    expect(shift).toMatchObject({ workDate: DAY, status: 'DRAFT', personId: staff.person.id })
    expect(shift.startAt).toEqual(at('18:00'))
    expect(shift.endAt).toEqual(at('02:00', '2026-12-29'))
  })

  it('keeps a template, a position and a staff term', async () => {
    const branch = await branchOf()
    const staff = await hire('Temp')
    const position = await createWorkPosition({ businessId: business.id, name: `Barista ${suffix()}` }, { viewer: owner })
    await createShiftTemplate({ businessId: business.id, branchId: branch.id, name: 'เช้า', startTime: '08:00', endTime: '16:00', breakMinutes: 60, positionId: position.id }, { viewer: owner })
    await setStaffTerm({ businessId: business.id, personId: staff.person.id, term: 'TEMPORARY' }, { viewer: owner })
    const setup = await getShiftSetup({ businessId: business.id, branchId: branch.id }, { viewer: owner })
    expect(setup.templates).toMatchObject([{ name: 'เช้า', startTime: '08:00', endTime: '16:00', positionId: position.id }])
    expect(setup.staff.find((row) => row.personId === staff.person.id)).toMatchObject({ term: 'TEMPORARY', displayName: 'Temp' })
    expect(setup.policy).toMatchObject({ timezone: 'Asia/Bangkok', graceMinutes: 5 })
  })

  it('refuses a person without an active Employment in the Business', async () => {
    const branch = await branchOf()
    const staff = await hire('Gone', { status: 'ON_LEAVE' })
    await expect(draft(branch, staff, '09:00', '17:00')).rejects.toMatchObject({ status: 422, message: 'EMPLOYMENT_NOT_ACTIVE' })
  })

  it('will not publish overlapping shifts for one person, even at another Branch', async () => {
    const [a, b] = [await branchOf('A'), await branchOf('B')]
    const staff = await hire('Busy')
    await draft(a, staff, '09:00', '17:00')
    await publish(a)
    await draft(b, staff, '16:00', '20:00')
    await expect(publish(b)).rejects.toMatchObject({ status: 409, message: 'SHIFT_OVERLAP' })
    expect(await prisma.shift.count({ where: { branchId: b.id, status: 'PUBLISHED' } })).toBe(0)
  })

  it('lets only one of two managers publish overlapping shifts', async () => {
    const [a, b] = [await branchOf('C'), await branchOf('D')]
    const staff = await hire('Raced')
    await draft(a, staff, '09:00', '13:00')
    await draft(b, staff, '12:00', '17:00')
    const results = await Promise.allSettled([publish(a), publish(b)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.shift.count({ where: { personId: staff.person.id, status: 'PUBLISHED' } })).toBe(1)
  })

  it('checks overlap when a published shift is edited', async () => {
    const branch = await branchOf()
    const staff = await hire('Edited')
    await draft(branch, staff, '09:00', '12:00')
    const later = await draft(branch, staff, '13:00', '17:00')
    await publish(branch)
    const current = await prisma.shift.findUnique({ where: { id: later.id } })
    await expect(updateShift(later.id, { version: current.version, startTime: '11:00' }, { viewer: owner }))
      .rejects.toMatchObject({ status: 409, message: 'SHIFT_OVERLAP' })
  })

  it('cancels a published shift and deletes a draft', async () => {
    const branch = await branchOf()
    const staff = await hire('Cancelled')
    const kept = await draft(branch, staff, '09:00', '12:00')
    await publish(branch)
    const extra = await draft(branch, null, '13:00', '15:00')
    const current = await prisma.shift.findUnique({ where: { id: kept.id } })
    await cancelShift(kept.id, { version: current.version }, { viewer: owner })
    await cancelShift(extra.id, { version: extra.version }, { viewer: owner })
    expect(await prisma.shift.findUnique({ where: { id: extra.id } })).toBeNull()
    expect(await prisma.shift.findUnique({ where: { id: kept.id } })).toMatchObject({ status: 'CANCELLED' })
  })

  it('copies a week as drafts once, leaving extra shifts behind', async () => {
    const branch = await branchOf()
    const staff = await hire('Weekly')
    await draft(branch, staff, '09:00', '17:00')
    await draft(branch, null, '18:00', '02:00')
    await draft(branch, staff, '19:00', '21:00', { source: 'EXTRA' })
    const input = { businessId: business.id, branchId: branch.id, fromWeek: DAY, toWeek: '2027-01-04' }
    await expect(copyShiftWeek(input, { viewer: owner })).resolves.toMatchObject({ created: 2, skipped: [] })
    await expect(copyShiftWeek(input, { viewer: owner })).resolves.toMatchObject({ created: 0 })
    const rows = await prisma.shift.findMany({ where: { branchId: branch.id, workDate: '2027-01-04' }, orderBy: { startAt: 'asc' } })
    expect(rows.map((r) => r.status)).toEqual(['DRAFT', 'DRAFT'])
    expect(rows[1].endAt).toEqual(at('02:00', '2027-01-05'))
  })
})

describe('FR-315 who may read and write', () => {
  it('shows staff published shifts only, without drafts or colleagues lateness', async () => {
    const branch = await branchOf()
    const [me, other] = [await hire('Me'), await hire('Other')]
    await draft(branch, me, '09:00', '17:00')
    await draft(branch, other, '09:00', '17:00')
    await publish(branch)
    await draft(branch, other, '18:00', '20:00', { note: 'secret draft' })

    const listed = await listShifts({ businessId: business.id, branchId: branch.id, from: DAY, to: DAY }, { viewer: staffViewer(me.person.id) })
    expect(listed.shifts.map((s) => s.status)).toEqual(['PUBLISHED', 'PUBLISHED'])
    expect(listed.canManage).toBe(false)

    const options = { viewer: staffViewer(me.person.id), now: at('09:30') }
    const board = await getShiftBoard({ businessId: business.id, branchId: branch.id }, options)
    const mine = board.current.find((row) => row.mine)
    const theirs = board.current.find((row) => !row.mine)
    expect(mine.status).toMatchObject({ code: 'NOT_ARRIVED', lateMinutes: 30 })
    expect(theirs.status).toEqual({ code: 'NOT_STARTED' })
    expect(theirs.punches).toBeUndefined()
    expect(board.unusual).toBeUndefined()

    const manager = await getShiftBoard({ businessId: business.id, branchId: branch.id }, { viewer: owner, now: at('09:30') })
    expect(manager.current.map((row) => row.status.lateMinutes)).toEqual([30, 30])
  })

  it('sorts the board into now, next, open and finished, across midnight', async () => {
    const branch = await branchOf()
    const [night, later] = [await hire('Nightbird'), await hire('Later')]
    await draft(branch, night, '18:00', '02:00')
    await createShift({ businessId: business.id, branchId: branch.id, workDate: '2026-12-29', startTime: '09:00', endTime: '17:00', employmentId: later.employment.id }, { viewer: owner })
    await createShift({ businessId: business.id, branchId: branch.id, workDate: '2026-12-29', startTime: '10:00', endTime: '14:00', employmentId: null }, { viewer: owner })
    await publish(branch, DAY, '2026-12-29')
    const board = await getShiftBoard({ businessId: business.id, branchId: branch.id }, { viewer: owner, now: at('01:00', '2026-12-29') })
    expect(board.current.map((r) => r.name)).toEqual(['Nightbird'])
    expect(board.next.map((r) => r.name)).toEqual(['Later'])
    expect(board.open).toHaveLength(1)
  })

  it('keeps staff from writing and hides the Business from outsiders', async () => {
    const branch = await branchOf()
    const staff = await hire('Writer')
    const input = { businessId: business.id, branchId: branch.id, workDate: DAY, startTime: '09:00', endTime: '10:00', employmentId: staff.employment.id }
    await expect(createShift(input, { viewer: staffViewer(staff.person.id) })).rejects.toMatchObject({ status: 404 })
    await expect(getShiftBoard({ businessId: business.id, branchId: branch.id }, { viewer: ownsElsewhere() })).rejects.toMatchObject({ status: 404 })
    // Signed in and able to see the Business, but not employed by it.
    await expect(getShiftBoard({ businessId: business.id, branchId: branch.id }, { viewer: staffViewer(randomUUID()) })).rejects.toMatchObject({ status: 404 })
    await expect(saveShiftPolicy({ businessId: business.id, branchId: branch.id, graceMinutes: 0 }, { viewer: staffViewer(staff.person.id) }))
      .rejects.toMatchObject({ status: 404 })
  })

  it('refuses everything while the module is off', async () => {
    const id = suffix()
    const off = await createBusiness({ tenantId: tenant.id, name: `Off ${id}`, code: `BUS-F315-OFF-${id}` })
    const viewer = makeViewer({ ownedBusinessIds: [off.id], visibleBusinessIds: [off.id], visibleDomains: ['people'] })
    await expect(getShiftSetup({ businessId: off.id }, { viewer })).rejects.toMatchObject({ status: 409, message: 'MODULE_DISABLED' })
  })
})

describe('FR-315 people domain', () => {
  it('refuses a staff member who was not granted the people domain', async () => {
    const branch = await branchOf()
    const staff = await hire('NoDomain')
    const viewer = makeViewer({
      role: 'MEMBER', visibleBusinessIds: [business.id], visibleDomains: ['projects'], principal: { id: staff.person.id, code: 'PER-N', displayName: 'N' },
    })
    await expect(getShiftBoard({ businessId: business.id, branchId: branch.id }, { viewer })).rejects.toMatchObject({ status: 404 })
  })
})
