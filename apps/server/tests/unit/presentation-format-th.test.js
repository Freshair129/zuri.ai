// @req FR-005, FR-009, FR-086 — the one Thai date helper and one currency helper.
// @tested tests/unit/presentation-format-th.test.js
import { describe, it, expect } from 'vitest'
import { formatDateTh, formatDateRangeTh, formatMoneyTh } from '@/lib/presentation/format-th'

describe('formatDateTh', () => {
  it('renders one Buddhist-era format regardless of host locale', () => {
    expect(formatDateTh('2026-12-18T05:00:00.000Z')).toBe('18 ธ.ค. 2569')
    expect(formatDateTh(new Date('2026-03-12T00:00:00.000Z'))).toBe('12 มี.ค. 2569')
  })

  it('reads the calendar day in Asia/Bangkok', () => {
    // 18:00Z on the 17th is already the 18th in Bangkok.
    expect(formatDateTh('2026-12-17T18:00:00.000Z')).toBe('18 ธ.ค. 2569')
  })

  it('can append the time and degrades to a dash for missing or invalid input', () => {
    expect(formatDateTh('2026-12-18T05:30:00.000Z', { withTime: true })).toBe('18 ธ.ค. 2569 12:30 น.')
    expect(formatDateTh(null)).toBe('—')
    expect(formatDateTh('not a date')).toBe('—')
  })

  it('formats ranges', () => {
    expect(formatDateRangeTh('2026-11-03T05:00:00Z', '2026-12-18T05:00:00Z')).toBe('3 พ.ย. 2569 – 18 ธ.ค. 2569')
    expect(formatDateRangeTh(null, '2026-12-18T05:00:00Z')).toBe('18 ธ.ค. 2569')
    expect(formatDateRangeTh(null, null)).toBe('—')
  })
})

describe('formatMoneyTh', () => {
  it('prefixes baht and groups thousands', () => {
    expect(formatMoneyTh(63000)).toBe('฿63,000')
    expect(formatMoneyTh(0)).toBe('฿0')
    expect(formatMoneyTh('1234567.5')).toBe('฿1,234,567.50')
    expect(formatMoneyTh(-1500)).toBe('-฿1,500')
  })

  it('never invents a zero for a missing amount', () => {
    expect(formatMoneyTh(null)).toBe('—')
    expect(formatMoneyTh(undefined)).toBe('—')
    expect(formatMoneyTh('abc')).toBe('—')
  })
})
