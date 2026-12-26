// @req FR-309, FR-310 — the booking slot appears only for a Business with one of
//   its modules on.
// @spec ADR-130
// @tested tests/unit/booking/booking-navigation.test.js
import { describe, expect, it } from 'vitest'
import { DOMAINS, domainBarSlots, domainForPath, isDomainAllowedForBusiness } from '@/config/domains'

const booking = DOMAINS.find((domain) => domain.key === 'booking')
const business = (modules) => ({ capabilitiesJson: JSON.stringify(modules) })
const barKeys = (of) => domainBarSlots(of).filter((slot) => slot.kind === 'domain').map((slot) => slot.domain.key)

describe('booking navigation', () => {
  it('is gated on either module', () => {
    expect(isDomainAllowedForBusiness(booking, business({}))).toBe(false)
    expect(isDomainAllowedForBusiness(booking, business({ reservations: true }))).toBe(true)
    expect(isDomainAllowedForBusiness(booking, business({ walkInQueue: true }))).toBe(true)
    expect(barKeys(business({ walkInQueue: true }))).toContain('booking')
  })

  it('owns its pages', () => {
    for (const item of booking.sub) expect(domainForPath(item.path).key).toBe('booking')
    expect(booking.sub[0]).toMatchObject({ label: 'ภาพรวม', path: '/booking' })
  })
})
