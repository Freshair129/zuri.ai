// @req FR-299 — below 768px the bottom navigation is Business Home, up to three
// granted domains in a fixed priority, then the menu; the menu sheet lists every
// other granted domain.
// @spec ADR-125 D1, D2, D3 — a presentation projection of the existing grants
// (FR-061) and capability gates (FR-169). It grants nothing and guards nothing.
// @tested tests/unit/mobile-nav.test.js
//
// Pure on purpose: no React, no fetch. `grantedKeys` is what
// `domainsForBusiness(viewer, businessId)` answers for the selected Business
// (`undefined` = unrestricted old fixture, exactly as `isDomainVisible` reads it).

import {
  DOMAINS, DOMAIN_GROUPS, domainForPath, groupForDomainKey, isDomainAllowedForBusiness, isDomainVisible,
} from '@/config/domains'

/** The fixed priority of ADR-125 D2, with the design's short labels. */
export const BOTTOM_BAR_PRIORITY = [
  { key: 'commerce', label: 'ขาย' },
  { key: 'inventory', label: 'สต็อก' },
  { key: 'projects', label: 'งาน' },
  { key: 'customer', label: 'แชท' },
  { key: 'procurement', label: 'จัดซื้อ' },
]

export const BOTTOM_BAR_DOMAIN_LIMIT = 3

const HOME_KEY = 'business-home'

export const domainRootPath = (domain) => domain.basePath || domain.sub[0].path

const domainByKey = (key) => DOMAINS.find((domain) => domain.key === key)

const openable = (domain, grantedKeys, business) => Boolean(domain)
  && !domain.soon
  && isDomainAllowedForBusiness(domain, business)
  && isDomainVisible(domain.key, grantedKeys)

/**
 * The bottom bar: `[home, ...at most three domains, menu]`. Home is first and
 * the menu last for every viewer; users cannot pin or reorder.
 */
export function composeBottomBar(grantedKeys, business) {
  const middle = BOTTOM_BAR_PRIORITY
    .filter(({ key }) => openable(domainByKey(key), grantedKeys, business))
    .slice(0, BOTTOM_BAR_DOMAIN_LIMIT)
    .map(({ key, label }) => ({ key, label, path: domainRootPath(domainByKey(key)) }))
  return [
    { key: HOME_KEY, label: 'หน้าหลัก', path: '/overview' },
    ...middle,
    { key: 'menu', label: 'เมนู', path: null },
  ]
}

/**
 * Every other domain the viewer sees in this Business, keeping the existing
 * groups. Reserved (`soon`) slots are listed disabled, as the domain bar does;
 * slots hidden from the domain bar and capability-gated ones are omitted.
 */
export function composeMenu(grantedKeys, business) {
  const onBar = new Set(composeBottomBar(grantedKeys, business).map((item) => item.key))
  const sections = new Map()
  const others = { key: 'others', label: 'ด้านอื่นของธุรกิจ', domains: [] }

  for (const domain of DOMAINS) {
    if (onBar.has(domain.key) || domain.hiddenFromDomainBar) continue
    if (!isDomainAllowedForBusiness(domain, business) || !isDomainVisible(domain.key, grantedKeys)) continue
    const group = groupForDomainKey(domain.key)
    if (!group) {
      others.domains.push(domain)
      continue
    }
    if (!sections.has(group.key)) sections.set(group.key, { key: group.key, label: group.label, domains: [] })
    sections.get(group.key).domains.push(domain)
  }

  const grouped = DOMAIN_GROUPS.map((group) => sections.get(group.key)).filter(Boolean)
  return [...grouped, others].filter((section) => section.domains.length > 0)
}

// A path segment that names one record of one Business.
const RECORD_SEGMENT = /\/([0-9a-f]{8}-[0-9a-f-]{27,}|c[a-z0-9]{20,})(?=\/|$)/i

/**
 * Where a quick switch lands (ADR-125 D3): the current page when the target
 * Business has its domain and the viewer is granted it, otherwise Business
 * Overview with a notice. A record page belongs to the Business being left, so
 * it falls back to that record's list page.
 */
export function switchDestination({ pathname, grantedKeys, business }) {
  if (pathname === '/overview') return { path: pathname, denied: false }
  const domain = pathname === '/profile' || pathname.startsWith('/profile/')
    ? domainByKey('platform')
    : domainForPath(pathname)
  if (!isDomainAllowedForBusiness(domain, business) || !isDomainVisible(domain.key, grantedKeys)) {
    return { path: '/overview', denied: true }
  }
  if (!RECORD_SEGMENT.test(pathname)) return { path: pathname, denied: false }
  const list = domain.sub
    .map((item) => item.path)
    .filter((path) => pathname.startsWith(`${path}/`))
    .sort((left, right) => right.length - left.length)[0]
  return { path: list || domainRootPath(domain), denied: false }
}
