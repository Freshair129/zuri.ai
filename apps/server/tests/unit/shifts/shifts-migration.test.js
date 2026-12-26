// @req FR-315, FR-316 — migration shape and backup custody of the shift tables.
// @spec ADR-132, ADR-057
// @tested tests/unit/shifts/shifts-migration.test.js
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parentsFirst, SNAPSHOT_MODELS } from '@/modules/project-manager/application/backup-service'
import { BUSINESS_CAPABILITIES } from '@/lib/business-capabilities'

const sql = readFileSync(path.resolve('supabase/migrations/20261227100000_staff_shifts.sql'), 'utf8')
const TABLES = ['ShiftPolicy', 'StaffWorkProfile', 'WorkPosition', 'ShiftTemplate', 'Shift', 'TimePunch']

describe('staff shifts foundation', () => {
  it('creates every table additively with forced row security and no public grant', () => {
    for (const table of TABLES) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`)
    for (const clause of ['ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY', 'FROM public, anon, authenticated, service_role']) expect(sql).toContain(clause)
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE FROM\b|\bUPDATE "|ADD COLUMN/)
  })

  it('exports every table, parents first', () => {
    const keys = TABLES.map((table) => table[0].toLowerCase() + table.slice(1))
    for (const key of keys) expect(SNAPSHOT_MODELS).toContain(key)
    expect(SNAPSHOT_MODELS.indexOf('employment')).toBeLessThan(SNAPSHOT_MODELS.indexOf('shift'))
    expect(SNAPSHOT_MODELS.indexOf('shift')).toBeLessThan(SNAPSHOT_MODELS.indexOf('timePunch'))
    const rows = [{ id: 'fix', replacesId: 'first' }, { id: 'first', replacesId: null }]
    expect(parentsFirst(rows, 'replacesId').map((r) => r.id)).toEqual(['first', 'fix'])
  })

  it('is a module a Business turns on, off by default', () => {
    expect(BUSINESS_CAPABILITIES.shifts).toEqual({ default: false, built: true })
  })
})
