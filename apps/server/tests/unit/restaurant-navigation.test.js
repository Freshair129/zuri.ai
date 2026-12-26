import { describe, expect, it } from 'vitest'
import { domainBarSlots, domainForPath } from '@/config/domains'
import { buildRouteEntries } from '@/components/layouts/CommandPalette'
import { composeMenu } from '@/lib/mobile-nav'

// @req FR-311 — the restaurant floor is in the menus only for a Business that
//   turned table service on.
// @spec ADR-130
// @tested tests/unit/restaurant-navigation.test.js
const on = { capabilitiesJson: '{"tableService":true}' }
const off = { capabilitiesJson: '{}' }
const inBar = (business) => domainBarSlots(business).some((slot) => slot.domain?.key === 'restaurant')

describe('restaurant navigation', () => {
  it('owns the floor route', () => {
    expect(domainForPath('/restaurant/floor').key).toBe('restaurant')
  })

  it('follows the tableService switch in the bar, the palette and the mobile menu', () => {
    for (const [business, shown] of [[on, true], [off, false], [undefined, false]]) {
      expect(inBar(business)).toBe(shown)
      expect(buildRouteEntries(undefined, business).some((row) => row.path === '/restaurant/floor')).toBe(shown)
      expect(composeMenu(undefined, business).some((section) => section.domains.some((d) => d.key === 'restaurant'))).toBe(shown)
    }
  })

  it('needs the restaurant grant', () => {
    expect(buildRouteEntries(['projects'], on).some((row) => row.path === '/restaurant/floor')).toBe(false)
  })
})
