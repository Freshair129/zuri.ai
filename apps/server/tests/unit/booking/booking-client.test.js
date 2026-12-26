// @req FR-309, FR-310
// @tested tests/unit/booking/booking-client.test.js
import { describe, expect, it } from 'vitest'
import { bangkokDate, bangkokInstant, minuteToTime, serviceWindow, thaiError } from '@/modules/booking/components/booking-client'

describe('booking client helpers', () => {
  it('works in Bangkok wall-clock time', () => {
    expect(bangkokInstant('2026-12-28', '18:00', 90)).toBe('2026-12-28T12:30:00.000Z')
    expect(bangkokDate('2026-12-28T17:30:00Z')).toBe('2026-12-29')
  })

  it('reads a closing time past midnight as the next day', () => {
    expect(serviceWindow('17:00', '02:00')).toEqual({ opensMinute: 1020, closesMinute: 1560 })
    expect(serviceWindow('10:00', '22:00')).toEqual({ opensMinute: 600, closesMinute: 1320 })
    expect(minuteToTime(1560)).toBe('02:00')
  })

  it('words refusals in Thai', () => {
    expect(thaiError(new Error('RESOURCE_UNAVAILABLE'))).toMatch(/จองแล้ว/)
    expect(thaiError(new Error('SOMETHING_ELSE'))).toContain('SOMETHING_ELSE')
  })
})
