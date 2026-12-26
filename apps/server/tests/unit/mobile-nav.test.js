// @req FR-299 — bottom bar composition from the viewer's per-Business grants and
// capabilities, the menu sheet's remainder, and the quick-switch destination.
// @spec ADR-125 D1, D2, D3
// @tested tests/unit/mobile-nav.test.js
import { describe, expect, it } from 'vitest'
import { DOMAINS } from '@/config/domains'
import { composeBottomBar, composeMenu, switchDestination } from '@/lib/mobile-nav'
import { domainsForBusiness } from '@/modules/identity/viewer-domains'
import { makeViewer } from '../factories/viewer'

const ALL = DOMAINS.map((domain) => domain.key)
// tableService on, so the restaurant slot (FR-311) is among the listed domains.
const BUSINESS = { id: 'biz-1', capabilitiesJson: '{"tableService":true}' }
const bar = (granted, business = BUSINESS) => composeBottomBar(granted, business).map((item) => item.label)
const menuKeys = (granted, business = BUSINESS) => composeMenu(granted, business).flatMap((s) => s.domains.map((d) => d.key))

describe('composeBottomBar', () => {
  it('gives an owner Home, the first three by priority, then the menu', () => {
    expect(bar(ALL)).toEqual(['หน้าหลัก', 'ขาย', 'สต็อก', 'งาน', 'เมนู'])
  })

  it.each([
    [['commerce', 'customer'], ['หน้าหลัก', 'ขาย', 'แชท', 'เมนู']],
    [['procurement', 'inventory'], ['หน้าหลัก', 'สต็อก', 'จัดซื้อ', 'เมนู']],
    [['projects'], ['หน้าหลัก', 'งาน', 'เมนู']],
    [['people', 'market'], ['หน้าหลัก', 'เมนู']],
    [[], ['หน้าหลัก', 'เมนู']],
  ])('fills the middle from grants %j', (granted, expected) => {
    expect(bar(granted)).toEqual(expected)
  })

  it('reads the grant of the selected Business, not the union', () => {
    const viewer = makeViewer({
      visibleBusinessIds: ['biz-1', 'biz-2'],
      ownedBusinessIds: ['biz-2'],
      domainsByBusinessId: { 'biz-1': ['projects'], 'biz-2': ALL },
    })
    expect(bar(domainsForBusiness(viewer, 'biz-1'))).toEqual(['หน้าหลัก', 'งาน', 'เมนู'])
    expect(bar(domainsForBusiness(viewer, 'unknown'))).toEqual(['หน้าหลัก', 'เมนู'])
  })

  it('links each slot to its domain root', () => {
    expect(composeBottomBar(ALL, BUSINESS).map((item) => item.path))
      .toEqual(['/overview', '/commerce', '/inventory', '/projects', null])
  })
})

describe('composeMenu', () => {
  it('lists every other granted domain, keeping the existing groups', () => {
    expect(composeMenu(ALL, BUSINESS).map((section) => section.label))
      .toEqual(['ซัพพลายเชน', 'ลูกค้าสัมพันธ์', 'ด้านอื่นของธุรกิจ'])
    const onBar = composeBottomBar(ALL, BUSINESS).map((item) => item.key)
    const reachable = [...onBar, ...menuKeys(ALL)]
    // `booking` is absent here: its modules are off for this Business (FR-308).
    for (const domain of DOMAINS.filter((d) => !d.hiddenFromDomainBar && d.key !== 'booking')) {
      expect(reachable.filter((key) => key === domain.key), domain.key).toHaveLength(1)
    }
  })

  it('never lists an ungranted domain', () => {
    expect(menuKeys(['commerce', 'people'])).toEqual(['people'])
  })

  it('applies the physicalStock capability gate to the warehouse slot', () => {
    expect(menuKeys(ALL)).toContain('warehouse')
    expect(menuKeys(ALL, { id: 'biz-1', capabilitiesJson: JSON.stringify({ physicalStock: false }) }))
      .not.toContain('warehouse')
  })
})

describe('switchDestination', () => {
  const to = (pathname, grantedKeys) => switchDestination({ pathname, grantedKeys, business: BUSINESS })

  it('keeps the current page when the target Business grants its domain', () => {
    expect(to('/commerce/orders', ['commerce'])).toEqual({ path: '/commerce/orders', denied: false })
    expect(to('/overview', [])).toEqual({ path: '/overview', denied: false })
  })

  it('falls back to Business Overview with a notice otherwise', () => {
    expect(to('/commerce/orders', ['projects'])).toEqual({ path: '/overview', denied: true })
    expect(to('/profile', ['projects'])).toEqual({ path: '/overview', denied: true })
  })

  it('leaves a record page of the old Business for its list', () => {
    expect(to('/projects/0b7a1c52-9d3e-4f10-8a61-2f4b9c0d7e11/board', ['projects']).path).toBe('/projects')
    expect(to('/inventory/products/clx0a1b2c3d4e5f6g7h8i9j0', ['inventory']).path).toBe('/inventory')
  })
})
