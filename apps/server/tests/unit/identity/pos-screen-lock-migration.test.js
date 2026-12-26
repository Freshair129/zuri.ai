// @req FR-301 — the production migration is additive, RLS-guarded and complete.
// @spec SDD-115, ADR-127, ADR-057
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SNAPSHOT_EXCLUDED_MODELS } from '@/modules/project-manager/application/backup-service'

const sql = readFileSync(path.resolve('supabase/migrations/20261225120000_pos_screen_lock.sql'), 'utf8')

describe('POS screen lock migration', () => {
  it('adds every counter column to Session without touching existing data', () => {
    for (const column of ['counterBusinessId', 'counterIdleSeconds', 'counterActivityAt', 'lockedAt', 'pinFailures', 'counterAnchorPersonId']) {
      expect(sql).toContain(`ADD COLUMN IF NOT EXISTS "${column}"`)
    }
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE FROM\b|\bUPDATE "/)
  })
  it('creates both tables with forced row security and no public grant', () => {
    expect(sql).toContain("ARRAY['StaffPosPin', 'CounterLockSetting']")
    for (const clause of ['ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY', 'FROM public, anon, authenticated, service_role']) expect(sql).toContain(clause)
  })
  it('keeps PIN hashes out of backup export', () => expect(SNAPSHOT_EXCLUDED_MODELS.staffPosPin).toMatch(/never exported/))
})
