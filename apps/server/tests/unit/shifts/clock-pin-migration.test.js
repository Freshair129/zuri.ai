// @req FR-316 — clock PIN migration shape and backup custody: credential material
//   is never exported.
// @spec ADR-132, ADR-057
// @tested tests/unit/shifts/clock-pin-migration.test.js
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SNAPSHOT_EXCLUDED_MODELS, SNAPSHOT_MODELS } from '@/modules/project-manager/application/backup-service'

const sql = readFileSync(path.resolve('supabase/migrations/20261228100000_clock_pin.sql'), 'utf8')

describe('clock PIN foundation', () => {
  it('creates both tables additively with forced row security and no public grant', () => {
    for (const table of ['ClockDevice', 'StaffPinActivation']) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`)
    for (const clause of ['ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY', 'FROM public, anon, authenticated, service_role']) expect(sql).toContain(clause)
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "clockOnly" BOOLEAN NOT NULL DEFAULT false')
    expect(sql).not.toMatch(/\bDROP TABLE\b|\bDROP COLUMN\b|\bDELETE FROM\b|\bUPDATE "/)
  })

  it('keeps devices, codes and PINs out of backup export', () => {
    for (const key of ['clockDevice', 'staffPinActivation', 'staffPosPin']) {
      expect(Object.keys(SNAPSHOT_EXCLUDED_MODELS)).toContain(key)
      expect(SNAPSHOT_MODELS).not.toContain(key)
    }
  })
})
