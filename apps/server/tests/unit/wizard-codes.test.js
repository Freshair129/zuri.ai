// @req FR-017 — the objective wizard's derived codes stay distinct for non-Latin names and
//   the wizard refuses to overwrite an existing record.
// @spec BR-009 — codes are plan identities; a known code means "update that record".
// @tested tests/unit/wizard-codes.test.js
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { asciiSlug, createCodeSpace, newCodeToken } from '@/modules/project-manager/components/wizard-codes'

describe('wizard codes for Latin names are unchanged', () => {
  it('slugs like the old wizard did', () => {
    expect(asciiSlug('Open Chiang Mai branch')).toBe('OPEN-CHIANG-MAI-BR')
    expect(asciiSlug('แคมเปญ 12.12')).toBe('1212')
    const codes = createCodeSpace({ token: 'TOK1234' })
    expect(codes.project('Launch')).toBe('PRJ-LAUNCH')
    const ws = codes.workstream('Design')
    expect(ws).toBe('WST-DESIGN')
    expect(codes.item(ws, 'Draft the brief now please')).toBe('WI-DESIGN-DRAFT-THE-BR')
  })

  it('still dedupes repeats inside one envelope', () => {
    const codes = createCodeSpace({ token: 'TOK1234' })
    expect(codes.workstream('Design')).toBe('WST-DESIGN')
    expect(codes.workstream('Design')).toBe('WST-DESIGN-2')
  })
})

describe('Thai-only names no longer collapse to one code', () => {
  it('uses the session token instead of the constant X', () => {
    const codes = createCodeSpace({ token: 'K3F9A2Z' })
    const project = codes.project('เปิดสาขาเชียงใหม่')
    const ws = codes.workstream('หาทำเลและสัญญาเช่า')
    const item = codes.item(ws, 'ดูทำเลนิมมาน')
    expect(project).toBe('PRJ-K3F9A2Z')
    expect(ws).toBe('WST-K3F9A2Z')
    expect(item).toBe('WI-K3F9A2Z-K3F9A2Z')
    for (const code of [project, ws, item]) expect(code).not.toMatch(/(^|-)X(-|$)/)
  })

  it('keeps several Thai streams and items distinct inside one session', () => {
    const codes = createCodeSpace({ token: 'K3F9A2Z' })
    const a = codes.workstream('งานหนึ่ง')
    const b = codes.workstream('งานสอง')
    expect(new Set([a, b]).size).toBe(2)
    const i1 = codes.item(a, 'รายการแรก')
    const i2 = codes.item(a, 'รายการสอง')
    expect(new Set([i1, i2]).size).toBe(2)
  })

  it('two wizard sessions get different codes for the same Thai name', () => {
    const first = createCodeSpace({ token: newCodeToken({ now: () => 1_000_000_000_000, random: () => 0.1 }) })
    const second = createCodeSpace({ token: newCodeToken({ now: () => 1_000_000_000_001, random: () => 0.7 }) })
    expect(first.project('เปิดสาขาเชียงใหม่')).not.toBe(second.project('เปิดสาขาเชียงใหม่'))
  })

  it('is deterministic for a given token, so re-rendering never changes the codes', () => {
    const a = createCodeSpace({ token: 'ABC1234' }).project('เปิดสาขา')
    const b = createCodeSpace({ token: 'ABC1234' }).project('เปิดสาขา')
    expect(a).toBe(b)
  })
})

describe('fresh codes after a collision', () => {
  it('salting appends the token to Latin-derived codes so they stop matching the old record', () => {
    const plain = createCodeSpace({ token: 'TOK1234' }).project('Launch')
    const salted = createCodeSpace({ token: 'TOK1234', salted: true })
    expect(salted.project('Launch')).toBe('PRJ-LAUNCH-TOK1234')
    expect(salted.project('Launch')).not.toBe(plain)
    expect(salted.workstream('Design')).toBe('WST-DESIGN-TOK1234')
  })

  it('requires a token', () => {
    expect(() => createCodeSpace({})).toThrow()
  })
})

describe('newCodeToken', () => {
  it('is short, upper-case base 36', () => {
    const token = newCodeToken()
    expect(token).toMatch(/^[0-9A-Z]{7}$/)
  })
})

describe('the wizard page uses the helper and refuses to update an existing record', () => {
  const page = readFileSync('src/app/(pm)/projects/new/page.jsx', 'utf8')

  it('no longer carries the lossy local slug()', () => {
    expect(page).not.toMatch(/function slug\(/)
    expect(page).not.toMatch(/return s \|\| 'X'/)
    expect(page).toContain("from '@/modules/project-manager/components/wizard-codes'")
  })

  it('blocks confirmation when the dry run reports an update, and offers fresh codes', () => {
    expect(page).toContain('summary?.updateCount')
    expect(page).toMatch(/disabled=\{busy \|\| !dry\?\.valid \|\| existingCount > 0\}/)
    expect(page).toContain('if (existingCount > 0) return')
    expect(page).toContain('useFreshCodes')
  })
})
