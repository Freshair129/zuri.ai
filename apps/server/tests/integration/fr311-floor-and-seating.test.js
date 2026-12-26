import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { BUSINESS_CAPABILITIES } from '@/lib/business-capabilities'
import { updateBusinessCapability } from '@/modules/business/application/business-capability-service'
import { createReservation } from '@/modules/booking/application/reservation-service'
import {
  checkDraft, createDraft, discardDraft, getFloorPlan, publishDraft, saveDraft,
} from '@/modules/restaurant/application/floor-plan-service'
import { openSession, updateSession } from '@/modules/restaurant/application/session-service'
import { assignStaff, listStaff, removeStaffAssignment } from '@/modules/restaurant/application/staff-service'
import { getFloorView } from '@/modules/restaurant/application/floor-view-service'

// @req FR-311, FR-312, FR-313, FR-314 — floor plan versions, table linking,
//   seating through the booking holder contract and staff per zone.
// @spec ADR-130, ADR-131
// @tested tests/integration/fr311-floor-and-seating.test.js

const NOW = new Date('2026-12-28T11:00:00Z') // 18:00 Asia/Bangkok
const later = (minutes) => new Date(+NOW + minutes * 60000)
const MODULES = ['tableService', 'reservations']
let tenant, business, owner, portfolio

beforeAll(async () => {
  for (const key of MODULES) BUSINESS_CAPABILITIES[key].built = true
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  portfolio = await createPortfolio({ name: `FR311 ${suffix}`, code: `PF-F311-${suffix}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `FR311 T ${suffix}`, code: `TNT-F311-${suffix}` })
  business = await createBusiness({ tenantId: tenant.id, name: `FR311 Biz ${suffix}`, code: `BUS-F311-${suffix}` })
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id] })
  for (const capability of MODULES) {
    const current = await prisma.business.findUnique({ where: { id: business.id } })
    await updateBusinessCapability(business.id, { version: current.version, capability, enabled: true }, { viewer: owner })
  }
})
afterAll(() => { BUSINESS_CAPABILITIES.reservations.built = false })

const el = (key, type, x, y, w, h, extra = {}) => ({
  key, floorKey: 'f1', layerKey: type === 'ZONE' || type === 'ROOM' ? 'zones' : 'furniture',
  type, label: key, x, y, w, h, rotation: 0, style: {}, ...extra,
})

async function venue() {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `Br ${suffix}`, code: `BR-F311-${suffix}` })
  const scope = { businessId: business.id, branchId: branch.id }
  const opts = { viewer: owner, now: NOW }
  return { branch, scope, opts }
}

/** Publish a plan: zone Z holding tables A1 and A2 (4 seats). */
async function published() {
  const v = await venue()
  const draft = await createDraft(v.scope, v.opts)
  const doc = {
    ...draft.doc,
    elements: [
      el('Z', 'ZONE', 500, 500, 800, 600),
      el('A1', 'TABLE', 300, 500, 120, 80, { style: { seats: 4, parentKey: 'Z' } }),
      el('A2', 'TABLE', 600, 500, 120, 80, { style: { seats: 4, parentKey: 'Z' } }),
    ],
  }
  const saved = await saveDraft({ ...v.scope, version: draft.version, doc }, v.opts)
  await publishDraft({ ...v.scope, version: saved.version }, v.opts)
  const view = await getFloorView(v.scope, v.opts)
  const id = (code) => view.resources.find((resource) => resource.code === code).id
  return { ...v, Z: id('Z'), A1: id('A1'), A2: id('A2') }
}

const resourcesOf = (branchId) => prisma.bookableResource.findMany({ where: { branchId }, orderBy: { code: 'asc' } })

describe('FR-314 draft, check and publish', () => {
  it('publishes a draft, creating and linking the bookable resources with confirmed parents', async () => {
    const v = await published()
    const resources = await resourcesOf(v.branch.id)
    expect(resources.map((row) => [row.code, row.kind, row.seatsPerUnit, row.status])).toEqual([
      ['A1', 'TABLE', 4, 'ACTIVE'], ['A2', 'TABLE', 4, 'ACTIVE'], ['Z', 'ZONE', 0, 'ACTIVE'],
    ])
    expect(resources.find((row) => row.code === 'A1').parentResourceId).toBe(v.Z)
    const plan = await getFloorPlan(v.scope, v.opts)
    expect(plan.draft).toBeNull()
    expect(plan.versions.map((version) => [version.number, version.status])).toEqual([[1, 'PUBLISHED']])
    const events = await prisma.auditEvent.findMany({ where: { entityType: 'FLOOR_PLAN', action: 'PUBLISHED', businessId: business.id } })
    expect(events.length).toBeGreaterThan(0)
  })

  it('keeps one draft, detects a concurrent edit and leaves the published plan untouched', async () => {
    const v = await published()
    const draft = await createDraft(v.scope, v.opts)
    await expect(createDraft(v.scope, v.opts)).rejects.toMatchObject({ status: 409, message: 'FLOOR_DRAFT_EXISTS' })
    const moved = { ...draft.doc, elements: draft.doc.elements.map((e) => (e.label === 'A1' ? { ...e, x: 200 } : e)) }
    await saveDraft({ ...v.scope, version: draft.version, doc: moved }, v.opts)
    await expect(saveDraft({ ...v.scope, version: draft.version, doc: moved }, v.opts)).rejects.toMatchObject({ status: 409, message: 'FLOOR_DRAFT_CHANGED' })
    await expect(publishDraft({ ...v.scope, version: draft.version }, v.opts)).rejects.toMatchObject({ status: 409 })
    const view = await getFloorView(v.scope, v.opts)
    expect(view.plan.doc.elements.find((e) => e.label === 'A1').x).toBe(300)
    await discardDraft({ ...v.scope, version: draft.version + 1 }, v.opts)
    expect((await getFloorPlan(v.scope, v.opts)).draft).toBeNull()
  })

  it('refuses duplicate table names and removing a table with a booking; archives a free removed one', async () => {
    const v = await published()
    await createReservation({
      ...v.scope, contactName: 'Nid', partySize: 2, startAt: later(600).toISOString(), endAt: later(720).toISOString(), items: [{ resourceId: v.A1 }],
    }, v.opts)
    const draft = await createDraft(v.scope, v.opts)
    const without = (label) => ({ ...draft.doc, elements: draft.doc.elements.filter((e) => e.label !== label) })
    let saved = await saveDraft({ ...v.scope, version: draft.version, doc: without('A1') }, v.opts)
    expect((await checkDraft(v.scope, v.opts)).errors).toEqual([expect.objectContaining({ code: 'REMOVED_IN_USE', label: 'A1' })])
    await expect(publishDraft({ ...v.scope, version: saved.version }, v.opts)).rejects.toMatchObject({ status: 409, message: 'FLOOR_PLAN_INVALID' })

    const duplicate = { ...draft.doc, elements: draft.doc.elements.map((e) => (e.label === 'A2' ? { ...e, label: 'a1' } : e)) }
    saved = await saveDraft({ ...v.scope, version: saved.version, doc: duplicate }, v.opts)
    await expect(publishDraft({ ...v.scope, version: saved.version }, v.opts)).rejects.toMatchObject({ status: 409 })

    saved = await saveDraft({ ...v.scope, version: saved.version, doc: without('A2') }, v.opts)
    await publishDraft({ ...v.scope, version: saved.version }, v.opts)
    expect((await prisma.bookableResource.findUnique({ where: { id: v.A2 } })).status).toBe('ARCHIVED')

    // Copy an earlier version into a new draft: publishing it brings the table back.
    const plan = await getFloorPlan(v.scope, v.opts)
    const first = plan.versions.find((version) => version.number === 1)
    const restored = await createDraft({ ...v.scope, fromVersionId: first.id }, v.opts)
    await publishDraft({ ...v.scope, version: restored.version }, v.opts)
    expect((await prisma.bookableResource.findUnique({ where: { id: v.A2 } })).status).toBe('ACTIVE')
    expect((await resourcesOf(v.branch.id))).toHaveLength(3)
  })

  it('refuses a viewer of another Business and a Business with the module off', async () => {
    const v = await venue()
    await expect(createDraft(v.scope, { viewer: ownsElsewhere(), now: NOW })).rejects.toMatchObject({ status: 404 })
    await expect(getFloorView(v.scope, { viewer: ownsElsewhere(), now: NOW })).rejects.toMatchObject({ status: 404 })
    const other = await createBusiness({ tenantId: tenant.id, name: 'Off', code: `BUS-OFF-${randomUUID().slice(0, 6)}` })
    const otherOwner = makeViewer({ ownedBusinessIds: [other.id], visibleBusinessIds: [other.id] })
    await expect(getFloorView({ businessId: other.id, branchId: v.branch.id }, { viewer: otherOwner, now: NOW }))
      .rejects.toMatchObject({ status: 409, message: 'MODULE_DISABLED' })
  })
})

const open = (v, extra) => openSession({ ...v.scope, partySize: 2, ...extra }, v.opts)
const held = (branchId) => prisma.resourceAllocation.findMany({ where: { branchId, releasedAt: null } })

describe('FR-311 seating', () => {
  it('seats a walk-in, refuses a second party and frees the table on close, then clears it', async () => {
    const v = await published()
    const session = await open(v, { items: [{ resourceId: v.A1 }] })
    expect(session.code).toMatch(/^TS-20261228-\d{3}$/)
    expect(+session.expectedEndAt).toBe(+later(90))
    await expect(open(v, { items: [{ resourceId: v.A1 }] })).rejects.toMatchObject({ status: 409 })
    await expect(open(v, { items: [{ resourceId: v.Z }] })).rejects.toMatchObject({ status: 409, message: 'TABLE_OCCUPIED' })
    expect((await getFloorView(v.scope, v.opts)).states[v.A1].state).toBe('BUSY')

    const closed = await updateSession(session.id, { version: session.version, action: 'close' }, v.opts)
    expect(closed.status).toBe('CLEARING')
    expect(await held(v.branch.id)).toHaveLength(0)
    expect((await getFloorView(v.scope, v.opts)).states[v.A1].state).toBe('CLEARING')
    const cleared = await updateSession(session.id, { version: closed.version, action: 'clear' }, v.opts)
    expect(cleared.status).toBe('CLOSED')
    expect((await getFloorView(v.scope, v.opts)).states[v.A1].state).toBe('FREE')
  })

  it('ends a walk-in at the next booking, warns it on overstay and moves a party', async () => {
    const v = await published()
    const booked = await createReservation({
      ...v.scope, contactName: 'Ton', partySize: 2, startAt: later(60).toISOString(), endAt: later(180).toISOString(), items: [{ resourceId: v.A1 }],
    }, v.opts)
    const session = await open(v, { items: [{ resourceId: v.A1 }] })
    expect(+session.expectedEndAt).toBe(+later(60))
    const extended = await updateSession(session.id, { version: session.version, action: 'extend', minutes: 30 }, v.opts)
    expect(extended.affectedReservationIds).toEqual([booked.id])
    const moved = await updateSession(session.id, { version: extended.version, action: 'move', items: [{ resourceId: v.A2 }] }, v.opts)
    expect((await held(v.branch.id)).filter((row) => row.holderId === session.id).map((row) => row.resourceId)).toEqual([v.A2])
    await expect(updateSession(session.id, { version: session.version, action: 'close' }, v.opts)).rejects.toMatchObject({ status: 409, message: 'SESSION_CHANGED' })
    expect(moved.status).toBe('OPEN')
  })

  it('moves a reservation\'s allocations to the session, counted once, and completes it on close', async () => {
    const v = await published()
    const onTime = await createReservation({
      ...v.scope, contactName: 'Mana', partySize: 3, startAt: later(-10).toISOString(), endAt: later(110).toISOString(), items: [{ resourceId: v.A1 }],
    }, { ...v.opts, now: later(-60) })
    const early = await createReservation({
      ...v.scope, contactName: 'Fon', partySize: 3, startAt: later(30).toISOString(), endAt: later(150).toISOString(), items: [{ resourceId: v.A2 }],
    }, v.opts)
    const before = await held(v.branch.id)
    const session = await open(v, { reservationId: onTime.id, partySize: undefined })
    expect(session.partySize).toBe(3)
    const after = await held(v.branch.id)
    expect(after).toHaveLength(before.length)
    expect(after.find((row) => row.resourceId === v.A1)).toMatchObject({ holderType: 'TABLE_SESSION', holderId: session.id })
    expect((await prisma.reservation.findUnique({ where: { id: onTime.id } })).status).toBe('SEATED')

    const second = await open(v, { reservationId: early.id, partySize: undefined })
    const moved = (await held(v.branch.id)).filter((row) => row.holderId === second.id)
    expect(moved).toHaveLength(1)
    expect(+moved[0].startAt).toBe(+NOW)

    await updateSession(session.id, { version: session.version, action: 'close' }, v.opts)
    expect((await prisma.reservation.findUnique({ where: { id: onTime.id } })).status).toBe('COMPLETED')
  })

  it('seats a queue ticket and marks it seated', async () => {
    const v = await published()
    const ticket = await prisma.queueTicket.create({
      data: { tenantId: tenant.id, ...v.scope, serviceDay: '2026-12-28', number: 1, partySize: 4, callingName: 'Bee' },
    })
    expect((await getFloorView(v.scope, v.opts)).queue.map((row) => row.id)).toEqual([ticket.id])
    const session = await open(v, { queueTicketId: ticket.id, partySize: undefined, items: [{ resourceId: v.A2 }] })
    expect(session).toMatchObject({ partySize: 4, partyName: 'Bee', queueTicketId: ticket.id })
    expect((await prisma.queueTicket.findUnique({ where: { id: ticket.id } })).status).toBe('SEATED')
    await expect(open(v, { queueTicketId: ticket.id, items: [{ resourceId: v.A1 }] })).rejects.toMatchObject({ status: 409 })
  })
})

async function employee(branchId, name, extra = {}) {
  const person = await prisma.person.create({ data: { code: `PER-${randomUUID().slice(0, 12)}`, displayName: name } })
  await prisma.employment.create({ data: { personId: person.id, tenantId: tenant.id, businessId: business.id, branchId, ...extra } })
  return person
}

describe('FR-312 staff per zone', () => {
  it('assigns an active employee for a shift and shows the zone staff on its tables', async () => {
    const v = await published()
    const nid = await employee(v.branch.id, 'Nid')
    const gone = await employee(v.branch.id, 'Gone', { status: 'ENDED' })
    const other = await createBranch({ tenantId: tenant.id, businessId: business.id, name: 'Other', code: `BR-O-${randomUUID().slice(0, 8)}` })
    const elsewhere = await employee(other.id, 'Elsewhere')
    const shift = { startAt: later(-60).toISOString(), endAt: later(300).toISOString() }
    const listed = await listStaff(v.scope, v.opts)
    expect(listed.assignable.map((row) => row.displayName)).toContain('Nid')
    expect(listed.assignable.map((row) => row.personId)).not.toContain(gone.id)
    expect(listed.assignable.map((row) => row.personId)).not.toContain(elsewhere.id)
    await expect(assignStaff({ ...v.scope, resourceId: v.Z, personId: gone.id, ...shift }, v.opts))
      .rejects.toMatchObject({ status: 422, message: 'PERSON_NOT_ASSIGNABLE' })
    const row = await assignStaff({ ...v.scope, resourceId: v.Z, personId: nid.id, ...shift }, v.opts)
    await expect(assignStaff({ ...v.scope, resourceId: v.Z, personId: nid.id, ...shift }, v.opts))
      .rejects.toMatchObject({ status: 409, message: 'ASSIGNMENT_OVERLAPS' })
    const view = await getFloorView(v.scope, v.opts)
    expect(view.staff[v.A1]).toEqual({ names: ['Nid'], fromResourceId: v.Z })
    expect((await held(v.branch.id))).toHaveLength(0)
    await expect(removeStaffAssignment(row.id, { viewer: ownsElsewhere(), now: NOW })).rejects.toMatchObject({ status: 404 })
    await removeStaffAssignment(row.id, v.opts)
    expect((await getFloorView(v.scope, v.opts)).staff).toEqual({})
  })
})
