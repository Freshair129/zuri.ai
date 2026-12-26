// @req FR-309 — hierarchy blocking both ways, pools, blocks, service hours,
//   holder moves and concurrent booking.
// @spec ADR-130 sections 3 to 5
// @tested tests/integration/fr309-bookable-resources.test.js
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { BUSINESS_CAPABILITIES } from '@/lib/business-capabilities'
import { applyBusinessPreset } from '@/modules/business/application/business-capability-service'
import {
  createBookableResource, createResourceBlock, endResourceBlock, replaceServiceHours, updateBookableResource,
} from '@/modules/booking/application/resource-service'
import {
  createReservation, getAvailability, setReservationStatus, updateReservation,
} from '@/modules/booking/application/reservation-service'
import {
  allocate, extendHolder, inBookingTransaction, releaseHolder, transferHolder,
} from '@/modules/booking/application/allocation-service'

const MODULES = ['reservations', 'walkInQueue', 'tableService']
const NOW = new Date('2026-12-27T02:00:00Z')
// 2026-12-28 in Asia/Bangkok; at('18:00') is local time.
const at = (hhmm, day = '2026-12-28') => new Date(`${day}T${hhmm}:00+07:00`)
let tenant, business, owner

beforeAll(async () => {
  for (const key of MODULES) BUSINESS_CAPABILITIES[key].built = true
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const portfolio = await createPortfolio({ name: `FR309 ${suffix}`, code: `PF-F309-${suffix}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `FR309 T ${suffix}`, code: `TNT-F309-${suffix}` })
  business = await createBusiness({ tenantId: tenant.id, name: `FR309 Biz ${suffix}`, code: `BUS-F309-${suffix}` })
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id] })
  await applyBusinessPreset(business.id, { version: business.version, preset: 'restaurant' }, { viewer: owner })
})
const shipped = MODULES.map((key) => BUSINESS_CAPABILITIES[key].built)
afterAll(() => MODULES.forEach((key, i) => { BUSINESS_CAPABILITIES[key].built = shipped[i] }))

/** A fresh Branch holding the ADR-130 section 5 layout. */
async function venue() {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `Br ${suffix}`, code: `BR-F309-${suffix}` })
  const add = (code, kind, extra = {}) => createBookableResource(
    { businessId: business.id, branchId: branch.id, code, name: code, kind, ...extra }, { viewer: owner })
  const Z1 = await add('Z1', 'ZONE')
  const T1 = await add('T1', 'TABLE', { parentResourceId: Z1.id, seatsPerUnit: 4, maxExtraSeats: 2 })
  const Z2 = await add('Z2', 'ZONE')
  const R1 = await add('R1', 'ROOM', { parentResourceId: Z2.id })
  const P1 = await add('P1', 'TABLE', { parentResourceId: R1.id, seatsPerUnit: 8, maxExtraSeats: 2 })
  const P2 = await add('P2', 'TABLE', { parentResourceId: R1.id, seatsPerUnit: 6, maxExtraSeats: 2 })
  const C = await add('C', 'EXTRA_SEAT', { quantity: 10 })
  const book = (items, from, to, extra = {}) => createReservation({
    businessId: business.id, branchId: branch.id, contactName: 'Nid', partySize: 2,
    startAt: from.toISOString(), endAt: to.toISOString(),
    items: items.map((item) => (item.resourceId ? item : { resourceId: item.id })), ...extra,
  }, { viewer: owner, now: NOW })
  return { branch, add, book, Z1, T1, Z2, R1, P1, P2, C }
}

const active = (branchId) => prisma.resourceAllocation.findMany({ where: { branchId, releasedAt: null } })

describe('FR-309 resource rules', () => {
  it('keeps pools outside the tree and a tree of zone, room, table', async () => {
    const v = await venue()
    await expect(v.add('X1', 'EXTRA_SEAT', { parentResourceId: v.Z1.id, quantity: 2 })).rejects.toMatchObject({ status: 422, message: 'POOL_HAS_NO_PARENT' })
    await expect(v.add('X2', 'TABLE', { parentResourceId: v.C.id })).rejects.toMatchObject({ status: 422, message: 'RESOURCE_PARENT_INVALID' })
    await expect(v.add('X3', 'ZONE', { parentResourceId: v.Z1.id })).rejects.toMatchObject({ status: 422, message: 'RESOURCE_PARENT_INVALID' })
    await expect(v.add('X4', 'TABLE', { quantity: 3 })).rejects.toMatchObject({ status: 422, message: 'UNIQUE_RESOURCE_QUANTITY' })
    await expect(v.add('T1', 'TABLE')).rejects.toMatchObject({ status: 409, message: 'RESOURCE_CODE_TAKEN' })
    await expect(createBookableResource({ businessId: business.id, branchId: v.branch.id, code: 'N', name: 'N', kind: 'TABLE' }, { viewer: ownsElsewhere() }))
      .rejects.toMatchObject({ status: 404 })
  })

  it('refuses re-parenting while the node has current or future allocations', async () => {
    const v = await venue()
    await v.book([v.P1], at('18:00'), at('20:00'))
    const current = await prisma.bookableResource.findUnique({ where: { id: v.R1.id } })
    await expect(updateBookableResource(v.R1.id, { version: current.version, parentResourceId: v.Z1.id }, { viewer: owner, now: NOW }))
      .rejects.toMatchObject({ status: 409, message: 'RESOURCE_HAS_ALLOCATIONS' })
  })
})

describe('FR-309 hierarchy and interval (ADR-130 worked example)', () => {
  it('blocks ancestors and descendants both ways while siblings stay free', async () => {
    const v = await venue()
    await v.book([v.P1], at('18:00'), at('20:00'))
    await expect(v.book([v.R1], at('19:00'), at('21:00'))).rejects.toMatchObject({ status: 409, message: 'RESOURCE_UNAVAILABLE' })
    await v.book([v.P2], at('19:00'), at('21:00'))
    await expect(v.book([v.Z2], at('20:00'), at('22:00'))).rejects.toMatchObject({ status: 409 })
    await v.book([v.R1, { resourceId: v.C.id, quantity: 4 }], at('21:00'), at('23:00'))
    await expect(v.book([v.P2], at('21:30'), at('22:30'))).rejects.toMatchObject({ status: 409 })
    await v.book([v.T1], at('21:30'), at('22:30'))
  })

  it('is half-open: a booking may start the minute another ends', async () => {
    const v = await venue()
    await v.book([v.T1], at('18:00'), at('21:00'))
    await v.book([v.T1], at('21:00'), at('22:00'))
    await expect(v.book([v.T1], at('20:59'), at('21:30'))).rejects.toMatchObject({ status: 409 })
  })

  it('refuses one holder holding a node and its descendant, and saves nothing', async () => {
    const v = await venue()
    await expect(v.book([v.R1, v.P1], at('18:00'), at('19:00'))).rejects.toMatchObject({ status: 422, message: 'HOLDER_NODE_AND_DESCENDANT' })
    expect(await active(v.branch.id)).toEqual([])
    expect(await prisma.reservation.count({ where: { branchId: v.branch.id } })).toBe(0)
  })

  it('holds many allocations all or nothing', async () => {
    const v = await venue()
    await v.book([v.P1], at('18:00'), at('20:00'))
    await expect(v.book([v.T1, v.P1], at('18:00'), at('20:00'))).rejects.toMatchObject({ status: 409 })
    expect(await active(v.branch.id)).toHaveLength(1)
  })
})

describe('FR-309 quantity pools', () => {
  it('offers quantity less allocated and blocked, at the peak of the interval', async () => {
    const v = await venue()
    const chairs = (quantity) => ({ resourceId: v.C.id, quantity })
    await v.book([v.P1, chairs(2)], at('18:00'), at('19:00'))
    await v.book([v.P2, chairs(2)], at('19:00'), at('20:00'))
    const availability = async () => (await getAvailability(
      { businessId: business.id, branchId: v.branch.id, startAt: at('18:00').toISOString(), endAt: at('20:00').toISOString() },
      { viewer: owner })).resources.find((r) => r.id === v.C.id)
    expect(await availability()).toMatchObject({ available: 8 })
    await createResourceBlock({ resourceId: v.C.id, quantity: 7, reason: 'broken', startAt: at('17:00').toISOString() }, { viewer: owner })
    expect(await availability()).toMatchObject({ available: 1 })
    await expect(v.book([v.T1, chairs(2)], at('18:00'), at('19:00'))).rejects.toMatchObject({ status: 409, message: 'POOL_UNAVAILABLE' })
    await v.book([v.T1, chairs(1)], at('18:00'), at('19:00'))
  })

  it('caps extra chairs at the held tables limit', async () => {
    const v = await venue()
    await expect(v.book([v.T1, { resourceId: v.C.id, quantity: 3 }], at('18:00'), at('19:00')))
      .rejects.toMatchObject({ status: 409, message: 'EXTRA_SEATS_OVER_TABLE_LIMIT' })
  })
})

describe('FR-309 blocks', () => {
  it('blocks a node and its descendants, flags affected reservations and cancels none', async () => {
    const v = await venue()
    const held = await v.book([v.P1], at('18:00'), at('20:00'))
    const block = await createResourceBlock({ resourceId: v.R1.id, reason: 'repair', startAt: at('17:00').toISOString(), endAt: at('23:00').toISOString() }, { viewer: owner })
    expect(block.affectedReservationIds).toEqual([held.id])
    expect(await prisma.reservation.findUnique({ where: { id: held.id } })).toMatchObject({ status: 'CONFIRMED', flagReason: 'repair' })
    await expect(v.book([v.P2], at('18:00'), at('19:00'))).rejects.toMatchObject({ status: 409, message: 'RESOURCE_BLOCKED' })
    await endResourceBlock(block.id, { version: 1 }, { viewer: owner, now: NOW })
    await v.book([v.P2], at('18:00'), at('19:00'))
  })

  it('a blocked table does not forbid its room; it lowers the offered seats and warns', async () => {
    const v = await venue()
    await createResourceBlock({ resourceId: v.P1.id, reason: 'broken leg', startAt: at('17:00').toISOString() }, { viewer: owner })
    const booked = await v.book([v.R1], at('18:00'), at('19:00'), { partySize: 10 })
    expect(booked.seats).toBe(6)
    expect(booked.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['DESCENDANT_BLOCKED', 'SEATS_BELOW_PARTY']))
  })
})

describe('FR-309 reservation changes and service hours', () => {
  it('reschedules atomically and frees allocations on cancel', async () => {
    const v = await venue()
    const first = await v.book([v.T1], at('18:00'), at('19:00'))
    const second = await v.book([v.T1], at('20:00'), at('21:00'))
    await expect(updateReservation(second.id, { version: 1, startAt: at('18:30').toISOString(), endAt: at('19:30').toISOString() }, { viewer: owner, now: NOW }))
      .rejects.toMatchObject({ status: 409, message: 'RESOURCE_UNAVAILABLE' })
    expect(await active(v.branch.id)).toHaveLength(2)
    await updateReservation(second.id, { version: 1, endAt: at('21:30').toISOString() }, { viewer: owner, now: NOW })
    await expect(setReservationStatus(first.id, { version: 9, status: 'CANCELLED' }, { viewer: owner, now: NOW })).rejects.toMatchObject({ status: 409 })
    await setReservationStatus(first.id, { version: 1, status: 'CANCELLED' }, { viewer: owner, now: NOW })
    await v.book([v.T1], at('18:00'), at('19:00'))
    await expect(setReservationStatus(first.id, { version: 2, status: 'CONFIRMED' }, { viewer: owner, now: NOW }))
      .rejects.toMatchObject({ status: 409, message: 'RESERVATION_TRANSITION_REFUSED' })
  })

  it('refuses a no-show before the start and seating after the booking ended', async () => {
    const v = await venue()
    const booked = await v.book([v.T1], at('18:00'), at('19:00'))
    await expect(setReservationStatus(booked.id, { version: 1, status: 'NO_SHOW' }, { viewer: owner, now: NOW }))
      .rejects.toMatchObject({ status: 409, message: 'RESERVATION_NOT_DUE' })
    await expect(setReservationStatus(booked.id, { version: 1, status: 'SEATED' }, { viewer: owner, now: at('19:00') }))
      .rejects.toMatchObject({ status: 409, message: 'RESERVATION_ENDED' })
    await setReservationStatus(booked.id, { version: 1, status: 'NO_SHOW' }, { viewer: owner, now: at('18:20') })
    expect(await active(v.branch.id)).toEqual([])
  })

  it('accepts a reservation only inside service hours, including past midnight', async () => {
    const v = await venue()
    await replaceServiceHours({ businessId: business.id, branchId: v.branch.id, rows: [
      { weekday: 1, opensMinute: 17 * 60, closesMinute: 25 * 60 },
      { serviceDay: '2027-01-04', closed: true },
    ] }, { viewer: owner })
    await v.book([v.T1], at('18:00'), at('19:00'))
    await v.book([v.T1], at('00:00', '2026-12-29'), at('01:00', '2026-12-29'))
    await expect(v.book([v.T1], at('16:00'), at('17:00'))).rejects.toMatchObject({ status: 422, message: 'OUTSIDE_SERVICE_HOURS' })
    await expect(v.book([v.T1], at('18:00', '2027-01-04'), at('19:00', '2027-01-04'))).rejects.toMatchObject({ message: 'OUTSIDE_SERVICE_HOURS' })
  })
})

describe('FR-309 holder contract used by seating', () => {
  it('moves allocations to a session without duplicating, extends with warnings and releases', async () => {
    const v = await venue()
    const first = await v.book([v.T1], at('18:00'), at('19:00'))
    const later = await v.book([v.T1], at('19:00'), at('20:00'))
    const from = { holderType: 'RESERVATION', holderId: first.id }
    const to = { holderType: 'TABLE_SESSION', holderId: randomUUID() }
    const scope = { businessId: business.id, branchId: v.branch.id, tenantId: tenant.id }
    await inBookingTransaction(prisma, (tx) => transferHolder(tx, { scope, from, to }))
    expect(await active(v.branch.id)).toHaveLength(2)
    const extended = await inBookingTransaction(prisma, (tx) => extendHolder(tx, { scope, ...to, endAt: at('19:30') }))
    expect(extended.affectedReservationIds).toEqual([later.id])
    expect((await prisma.reservation.findUnique({ where: { id: later.id } })).flaggedAt).not.toBeNull()
    await inBookingTransaction(prisma, (tx) => releaseHolder(tx, { scope, ...to }))
    expect((await active(v.branch.id)).map((a) => a.holderId)).toEqual([later.id])
  })
})

describe('FR-309 concurrent booking', () => {
  const settle = async (promises) => {
    const results = await Promise.allSettled(promises)
    return {
      ok: results.filter((r) => r.status === 'fulfilled').length,
      refused: results.filter((r) => r.status === 'rejected').map((r) => r.reason.message),
    }
  }

  it('lets exactly one of two requests take the same table', async () => {
    const v = await venue()
    const result = await settle([v.book([v.T1], at('18:00'), at('19:00')), v.book([v.T1], at('18:00'), at('19:00'))])
    expect(result).toEqual({ ok: 1, refused: ['RESOURCE_UNAVAILABLE'] })
  })

  it('lets exactly one of a room and its table through', async () => {
    const v = await venue()
    const result = await settle([v.book([v.R1], at('18:00'), at('19:00')), v.book([v.P2], at('18:00'), at('19:00'))])
    expect(result).toEqual({ ok: 1, refused: ['RESOURCE_UNAVAILABLE'] })
  })

  it('lets both sibling tables through', async () => {
    const v = await venue()
    const result = await settle([v.book([v.P1], at('18:00'), at('19:00')), v.book([v.P2], at('18:00'), at('19:00'))])
    expect(result).toEqual({ ok: 2, refused: [] })
  })

  it('never overbooks a pool', async () => {
    const v = await venue()
    await createResourceBlock({ resourceId: v.C.id, quantity: 8, reason: 'broken', startAt: at('17:00').toISOString() }, { viewer: owner })
    const chairs = { resourceId: v.C.id, quantity: 2 }
    const result = await settle([v.book([v.P1, chairs], at('18:00'), at('19:00')), v.book([v.T1, chairs], at('18:00'), at('19:00'))])
    expect(result).toEqual({ ok: 1, refused: ['POOL_UNAVAILABLE'] })
  })
})

// The reservation code is unique, so two createReservation calls also collide on
// it. These races skip it and hold each transaction open, so only the resource
// lock stands between the two writers.
describe('FR-309 the resource lock on its own', () => {
  const race = async (v, first, second) => {
    const scope = { tenantId: tenant.id, businessId: business.id, branchId: v.branch.id }
    const claim = (items) => inBookingTransaction(prisma, async (tx) => {
      await allocate(tx, { scope, holderType: 'TABLE_SESSION', holderId: randomUUID(), items, startAt: at('18:00'), endAt: at('19:00') })
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
    const results = await Promise.allSettled([claim(first), claim(second)])
    return results.map((r) => (r.status === 'fulfilled' ? 'ok' : r.reason.message)).sort()
  }
  const one = (resource, quantity = 1) => ({ resourceId: resource.id, quantity })

  it('same table', async () => {
    const v = await venue()
    expect(await race(v, [one(v.T1)], [one(v.T1)])).toEqual(['RESOURCE_UNAVAILABLE', 'ok'])
  })
  it('parent against child', async () => {
    const v = await venue()
    expect(await race(v, [one(v.Z2)], [one(v.P2)])).toEqual(['RESOURCE_UNAVAILABLE', 'ok'])
  })
  it('siblings', async () => {
    const v = await venue()
    expect(await race(v, [one(v.P1)], [one(v.P2)])).toEqual(['ok', 'ok'])
  })
  it('one pool from two trees', async () => {
    const v = await venue()
    await createResourceBlock({ resourceId: v.C.id, quantity: 8, reason: 'broken', startAt: at('17:00').toISOString() }, { viewer: owner })
    expect(await race(v, [one(v.P1), one(v.C, 2)], [one(v.T1), one(v.C, 2)])).toEqual(['POOL_UNAVAILABLE', 'ok'])
  })
})
