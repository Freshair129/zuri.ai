// @req FR-309 — migration shape, restore order and backup custody.
// @spec ADR-130, ADR-057
// @tested tests/unit/booking/booking-foundation.test.js
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parentsFirst, SNAPSHOT_EXCLUDED_MODELS, SNAPSHOT_MODELS } from '@/modules/project-manager/application/backup-service'

const sql = readFileSync(path.resolve('supabase/migrations/20261226120000_booking_restaurant_foundation.sql'), 'utf8')
const TABLES = ['BookableResource', 'ResourceAllocation', 'ResourceBlock', 'ServiceHours', 'Reservation', 'QueueTicket',
  'FloorPlan', 'FloorPlanVersion', 'Floor', 'FloorLayer', 'FloorElement', 'TableSession', 'FloorStaffAssignment', 'DisplayDevice']

describe('booking and restaurant foundation', () => {
  it('creates every table additively with forced row security and no public grant', () => {
    for (const table of TABLES) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`)
    for (const clause of ['ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY', 'FROM public, anon, authenticated, service_role']) expect(sql).toContain(clause)
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE FROM\b|\bUPDATE "|ADD COLUMN/)
  })

  it('exports business records and keeps display credentials out', () => {
    for (const table of TABLES.filter((t) => t !== 'DisplayDevice')) expect(SNAPSHOT_MODELS).toContain(table[0].toLowerCase() + table.slice(1))
    expect(SNAPSHOT_EXCLUDED_MODELS.displayDevice).toMatch(/never exported/)
  })

  it('restores a resource tree parents first', () => {
    const rows = [{ id: 't', parentResourceId: 'r' }, { id: 'r', parentResourceId: 'z' }, { id: 'z', parentResourceId: null }]
    expect(parentsFirst(rows).map((r) => r.id)).toEqual(['z', 'r', 't'])
  })
})
