// @req FR-299 — what the phone member list and the permission sheet say about a
//   Membership row: who it is, its role and which domains it sees.
// @req FR-038, FR-062 — reads only fields the roster already returns; authority
//   stays the server's `manageable` flag.
// @spec ADR-125 D4 — presentation only, no I/O.
// @tested tests/unit/member-list-view.test.js

import { DOMAINS } from '@/config/domains'

/** The domains a role and a key list open: an owner sees all of them (FR-038). */
export function visibleDomainKeys(role, domainKeys = []) {
  return role === 'OWNER' ? DOMAINS.map((domain) => domain.key) : DOMAINS.map((domain) => domain.key).filter((key) => domainKeys.includes(key))
}

export function domainSummary(membership) {
  if (membership.role === 'OWNER') return 'ทุกโดเมน'
  const labels = DOMAINS.filter((domain) => membership.domainKeys.includes(domain.key)).map((domain) => domain.label)
  return labels.length ? labels.join(', ') : 'ยังไม่เห็นโดเมนใด'
}

/** A tenant-wide Membership has no Business; it is listed but not edited here. */
export function scopeLabel(membership) {
  return membership.business?.name || 'สมาชิกระดับองค์กร'
}

export function memberCounts(memberships) {
  const owners = memberships.filter((row) => row.role === 'OWNER').length
  return { all: memberships.length, OWNER: owners, MEMBER: memberships.length - owners }
}

/** Ids of the rows the search text and the role chip leave on screen. */
export function matchingMemberIds(memberships, { query = '', role = 'all' } = {}) {
  const text = query.trim().toLocaleLowerCase('th')
  return new Set(memberships
    .filter((row) => role === 'all' || row.role === role)
    .filter((row) => !text || [row.person?.displayName, row.person?.code].some((value) => String(value || '').toLocaleLowerCase('th').includes(text)))
    .map((row) => row.id))
}

/** The roster spans more than one Business, so each row has to name its own. */
export function spansBusinesses(memberships) {
  return new Set(memberships.filter((row) => row.business).map((row) => row.business.id)).size > 1
}
