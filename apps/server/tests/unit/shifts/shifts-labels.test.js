// @req FR-315 — every status code and refusal the service sends has Thai wording.
// @spec ADR-132
// @tested tests/unit/shifts/shifts-labels.test.js
import { describe, expect, it } from 'vitest'
import { durationText, refusalText, statusText, TERM_LABELS } from '@/modules/shifts/components/labels'
import { STAFF_WORK_TERMS } from '@/lib/validation/enums'
import { DOMAINS } from '@/config/domains'

describe('shift wording', () => {
  it('names every status in Thai', () => {
    for (const code of ['OPEN', 'UPCOMING', 'NOT_STARTED', 'DUE', 'NOT_ARRIVED', 'MISSING', 'WORKING', 'ENDING_SOON', 'ON_BREAK', 'BREAK_OVER', 'OVERDUE_OUT', 'DONE']) {
      expect(statusText({ code, minutes: 5 }).text).toMatch(/[ก-๙]/)
    }
    expect(statusText({ code: 'WORKING', minutes: 95 }).text).toBe('กำลังทำงาน เหลือ 1 ชม. 35 นาที')
    expect(statusText({ code: 'WORKING' }).text).toBe('กำลังทำงาน')
    expect(durationText(120)).toBe('2 ชม.')
  })

  it('turns refusal codes into Thai and labels every term', () => {
    expect(refusalText('SHIFT_OVERLAP')).toMatch(/ซ้อนกัน/)
    expect(refusalText('something else')).toBe('something else')
    for (const term of STAFF_WORK_TERMS) expect(TERM_LABELS[term]).toBeTruthy()
  })

  it('sits under the team and people menu', () => {
    const people = DOMAINS.find((domain) => domain.key === 'people')
    expect(people.sub.map((item) => item.path)).toContain('/people/shifts')
  })
})
