import { describe, expect, it } from 'vitest'
import {
  checkPlan, emptyPlanDoc, isDrawnInside, snapToWall, suggestParent,
} from '@/modules/restaurant/domain/floor-plan'
import { effectiveStaff, resourceStates } from '@/modules/restaurant/domain/floor-state'

// @req FR-313, FR-314, FR-311, FR-312 — pure floor plan rules: the publish
//   checks, the parent suggestion, table states and staff inheritance.
// @spec ADR-131, ADR-130 section 7
// @tested tests/unit/restaurant-floor-domain.test.js

const el = (key, type, x, y, w, h, extra = {}) => ({
  key, floorKey: 'f1', layerKey: 'furniture', type, label: key, x, y, w, h, rotation: 0, style: {}, ...extra,
})
const doc = (elements) => ({ ...emptyPlanDoc(), elements })

describe('FR-314 publish checks', () => {
  it('refuses duplicate and empty table names, whatever the letter case', () => {
    const { errors } = checkPlan(doc([el('a', 'TABLE', 100, 100, 70, 70, { label: 'A1' }), el('b', 'TABLE', 400, 100, 70, 70, { label: ' a1 ' }), el('c', 'TABLE', 700, 100, 70, 70, { label: '' })]))
    expect(errors.map((error) => error.code).sort()).toEqual(['DUPLICATE_NAME', 'NAME_REQUIRED'])
  })

  it('warns, but does not refuse, on overlapping tables, a blocked or narrow walkway', () => {
    const { errors, warnings } = checkPlan(doc([
      el('A1', 'TABLE', 100, 100, 100, 100), el('A2', 'TABLE', 150, 120, 100, 100),
      el('walk', 'AISLE', 100, 100, 400, 80),
    ]))
    expect(errors).toEqual([])
    expect([...new Set(warnings.map((warning) => warning.code))].sort()).toEqual(['AISLE_BLOCKED', 'AISLE_NARROW', 'TABLE_OVERLAP'])
  })

  it('refuses removing a bookable element that is in use', () => {
    const published = doc([el('A1', 'TABLE', 100, 100, 70, 70, { resourceId: 'r1' })])
    const { errors } = checkPlan(doc([]), { published, busyResourceIds: new Set(['r1']) })
    expect(errors).toEqual([expect.objectContaining({ code: 'REMOVED_IN_USE', label: 'A1' })])
    expect(checkPlan(doc([]), { published, busyResourceIds: new Set() }).errors).toEqual([])
  })
})

describe('FR-313 parent suggestion and door snapping', () => {
  const zone = el('zone', 'ZONE', 500, 500, 800, 800)
  const room = el('room', 'ROOM', 700, 700, 300, 300)

  it('proposes the smallest enclosing area and applies nothing by itself', () => {
    const table = el('A1', 'TABLE', 700, 700, 70, 70)
    expect(suggestParent(doc([zone, room, table]), table)?.key).toBe('room')
    expect(suggestParent(doc([zone, room, table]), room)?.key).toBe('zone')
    expect(suggestParent(doc([zone, table]), zone)).toBeNull()
    expect(table.style.parentKey).toBeUndefined()
    expect(isDrawnInside(zone, table)).toBe(true)
  })

  it('snaps a door onto a nearby wall with the wall angle', () => {
    const wall = el('w', 'WALL', 500, 10, 600, 15)
    expect(snapToWall(doc([wall]), el('d', 'DOOR', 420, 40, 90, 15), 'f1')).toEqual({ x: 420, y: 10, rotation: 0 })
    expect(snapToWall(doc([wall]), el('d', 'DOOR', 420, 400, 90, 15), 'f1')).toBeNull()
  })
})

const NOW = new Date('2026-12-28T12:00:00Z')
const inMin = (minutes) => new Date(+NOW + minutes * 60000)
const resources = [
  { id: 'Z', kind: 'ZONE', parentResourceId: null },
  { id: 'R', kind: 'ROOM', parentResourceId: 'Z' },
  { id: 'P1', kind: 'TABLE', parentResourceId: 'R' },
  { id: 'P2', kind: 'TABLE', parentResourceId: 'R' },
  { id: 'T', kind: 'TABLE', parentResourceId: null },
  { id: 'C', kind: 'EXTRA_SEAT', parentResourceId: null },
]
const alloc = (resourceId, holderType, holderId, from, to, extra = {}) => ({
  resourceId, holderType, holderId, startAt: inMin(from), endAt: inMin(to), releasedAt: null, ...extra,
})
const state = (input) => resourceStates({ resources, sessions: [], allocations: [], blocks: [], now: NOW, ...input })

describe('FR-311 table states', () => {
  it('shows busy on the holder, held for the whole room below it and free siblings', () => {
    const states = state({
      sessions: [{ id: 's', status: 'OPEN' }],
      allocations: [alloc('R', 'TABLE_SESSION', 's', -30, 60)],
    })
    expect(states.R).toMatchObject({ state: 'BUSY', sessionId: 's' })
    expect(states.P1).toMatchObject({ state: 'HELD', byResourceId: 'R' })
    expect(states.T.state).toBe('FREE')
    expect(states.C).toBeUndefined()
  })

  it('keeps a party that overstays busy', () => {
    const states = state({ sessions: [{ id: 's', status: 'OPEN' }], allocations: [alloc('T', 'TABLE_SESSION', 's', -120, -5)] })
    expect(states.T).toMatchObject({ state: 'BUSY', overdue: true })
  })

  it('shows a reservation within 75 minutes, a block and a table waiting to be cleared', () => {
    const reserved = state({ allocations: [alloc('P1', 'RESERVATION', 'v', 60, 180), alloc('T', 'RESERVATION', 'w', 200, 260)] })
    expect(reserved.P1).toMatchObject({ state: 'RESERVED', reservationId: 'v' })
    expect(reserved.T).toMatchObject({ state: 'FREE', nextReservationId: 'w' })
    const blocked = state({ blocks: [{ resourceId: 'R', startAt: inMin(-10), endAt: null }] })
    expect(blocked.P2.state).toBe('OUT_OF_USE')
    const clearing = state({
      sessions: [{ id: 's', status: 'CLEARING', closedAt: inMin(-2) }],
      allocations: [alloc('T', 'TABLE_SESSION', 's', -60, 30, { releasedAt: inMin(-2) })],
    })
    expect(clearing.T).toMatchObject({ state: 'CLEARING', sessionId: 's' })
  })
})

describe('FR-312 staff on duty', () => {
  const assignment = (resourceId, name, from = -60, to = 60) => ({ resourceId, personId: name, displayName: name, startAt: inMin(from), endAt: inMin(to) })

  it('shows own staff, else the nearest ancestor that has some at that instant', () => {
    const staff = effectiveStaff({ resources, assignments: [assignment('Z', 'Nid'), assignment('P1', 'Boy'), assignment('R', 'Late', 60, 120)], now: NOW })
    expect(staff.P1).toEqual({ names: ['Boy'], fromResourceId: 'P1' })
    expect(staff.P2).toEqual({ names: ['Nid'], fromResourceId: 'Z' })
    expect(staff.T).toBeUndefined()
  })
})
