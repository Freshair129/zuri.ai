// @req FR-315 — live statuses at minute 0, 4, 5, across midnight, breaks and
//   what a colleague may see.
// @spec ADR-132 D4, D5
// @tested tests/unit/shifts/shift-status.test.js
import { describe, expect, it } from 'vitest'
import { shiftStatus, redactForColleague, punchSequenceError, effectivePunches } from '@/modules/shifts/domain/status'
import { localDate, zonedToUtc } from '@/modules/shifts/domain/time'

const policy = { graceMinutes: 5, earlyClockInMinutes: 15, endingSoonMinutes: 30 }
const at = (hhmm, day = '2026-12-28') => new Date(`${day}T${hhmm}:00+07:00`)
const shift = { startAt: at('09:00'), endAt: at('17:00'), breakMinutes: 60 }
const punch = (type, hhmm, id = `${type}-${hhmm}`, extra = {}) => ({ id, type, at: at(hhmm), ...extra })
const status = (now, punches = [], s = shift) => shiftStatus(s, punches, at(now), policy)

describe('FR-315 live status', () => {
  it('counts down before the start', () => {
    expect(status('08:48')).toMatchObject({ code: 'UPCOMING', minutes: 12, lateMinutes: 0 })
  })

  it('is due from minute 0 to 4 and not arrived from minute 5', () => {
    expect(status('09:00')).toMatchObject({ code: 'DUE', lateMinutes: 0 })
    expect(status('09:04')).toMatchObject({ code: 'DUE', lateMinutes: 0 })
    expect(status('09:05')).toMatchObject({ code: 'NOT_ARRIVED', minutes: 5, lateMinutes: 5 })
  })

  it('keeps the late label while working, counted from the shift start', () => {
    expect(status('10:00', [punch('IN', '09:04')])).toMatchObject({ code: 'WORKING', minutes: 420, lateMinutes: 0 })
    expect(status('10:00', [punch('IN', '09:07')])).toMatchObject({ code: 'WORKING', lateMinutes: 7 })
  })

  it('marks the end of a shift, a missing clock-out and a shift nobody punched', () => {
    const inn = [punch('IN', '08:55')]
    expect(status('16:30', inn)).toMatchObject({ code: 'ENDING_SOON', minutes: 30 })
    expect(status('17:20', inn)).toMatchObject({ code: 'OVERDUE_OUT', minutes: 20 })
    expect(status('18:00')).toMatchObject({ code: 'MISSING' })
    expect(status('18:00', [...inn, punch('OUT', '17:01')])).toMatchObject({ code: 'DONE', lateMinutes: 0 })
  })

  it('shows a break, and a break past the planned minutes', () => {
    const open = [punch('IN', '09:00'), punch('BREAK_START', '12:00')]
    expect(status('12:30', open)).toMatchObject({ code: 'ON_BREAK', minutes: 30 })
    expect(status('13:10', open)).toMatchObject({ code: 'BREAK_OVER', minutes: 10 })
    expect(status('14:00', [...open, punch('BREAK_END', '12:30')])).toMatchObject({ code: 'WORKING' })
  })

  it('handles a shift across midnight', () => {
    const night = { startAt: at('18:00'), endAt: at('02:00', '2026-12-29'), breakMinutes: 0 }
    const result = shiftStatus(night, [punch('IN', '18:00')], at('01:00', '2026-12-29'), policy)
    expect(result).toMatchObject({ code: 'WORKING', minutes: 60 })
  })

  it('ignores a punch that a correction replaced', () => {
    const wrong = punch('IN', '09:30', 'p1')
    const fixed = punch('IN', '09:00', 'p2', { replacesId: 'p1' })
    expect(effectivePunches([wrong, fixed]).map((p) => p.id)).toEqual(['p2'])
    expect(status('10:00', [wrong, fixed])).toMatchObject({ lateMinutes: 0 })
  })

  it('accepts only in, break, break end, out in order', () => {
    expect(punchSequenceError([punch('IN', '09:00'), punch('BREAK_START', '12:00'), punch('BREAK_END', '13:00'), punch('OUT', '17:00')])).toBeNull()
    for (const bad of [[punch('OUT', '17:00')], [punch('IN', '09:00'), punch('IN', '09:01')],
      [punch('IN', '09:00'), punch('BREAK_START', '12:00'), punch('OUT', '13:00')], [punch('IN', '09:00'), punch('OUT', '17:00'), punch('BREAK_START', '18:00')]]) {
      expect(punchSequenceError(bad)).not.toBeNull()
    }
  })

  it('tells a colleague "not started" and never how late anyone is', () => {
    expect(redactForColleague(status('09:20'))).toEqual({ code: 'NOT_STARTED' })
    expect(redactForColleague(status('09:02'))).toEqual({ code: 'NOT_STARTED' })
    expect(redactForColleague(status('18:00'))).toEqual({ code: 'NOT_STARTED' })
    expect(redactForColleague(status('17:20', [punch('IN', '09:30')]))).toEqual({ code: 'WORKING' })
    expect(redactForColleague(status('13:10', [punch('IN', '09:00'), punch('BREAK_START', '12:00')]))).toEqual({ code: 'ON_BREAK' })
    expect(redactForColleague(status('10:00', [punch('IN', '09:30')]))).toEqual({ code: 'WORKING', minutes: 420 })
  })
})

describe('FR-315 Branch time', () => {
  it('turns a Branch date and minute into an instant, past midnight too', () => {
    expect(zonedToUtc('2026-12-28', 9 * 60, 'Asia/Bangkok')).toEqual(at('09:00'))
    expect(zonedToUtc('2026-12-28', 26 * 60, 'Asia/Bangkok')).toEqual(at('02:00', '2026-12-29'))
    expect(localDate(at('00:30', '2026-12-29'), 'Asia/Bangkok')).toBe('2026-12-29')
  })
})
