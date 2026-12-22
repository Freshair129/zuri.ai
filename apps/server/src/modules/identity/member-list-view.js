// @req FR-299 — what the phone member list and the permission sheet say about a
//   Membership row: who it is, its role and which domains it sees.
// @req FR-038, FR-062 — reads only fields the roster already returns; authority
//   stays the server's `manageable` flag and `accessState` statement. A row
//   that is not ACTIVE is never worded as granting anything; the desktop cards
//   use the same words.
// @spec ADR-125 D4 — presentation only, no I/O.
// @tested tests/unit/member-list-view.test.js

import { DOMAINS } from '@/config/domains'

/** The domains a role and a key list open: an owner sees all of them (FR-038). */
export function visibleDomainKeys(role, domainKeys = []) {
  return role === 'OWNER' ? DOMAINS.map((domain) => domain.key) : DOMAINS.map((domain) => domain.key).filter((key) => domainKeys.includes(key))
}

const INACTIVE = {
  PENDING: { label: 'รอเปิดใช้สิทธิ์', reason: 'สิทธิ์ตามรายการนี้ยังไม่เปิดใช้ จึงยังเข้าถึงอะไรไม่ได้ และแก้ไขจากหน้านี้ไม่ได้' },
  SUSPENDED: { label: 'ถูกระงับสิทธิ์', reason: 'สิทธิ์ตามรายการนี้ถูกระงับอยู่ ระหว่างนี้เข้าถึงอะไรไม่ได้ และแก้ไขจากหน้านี้ไม่ได้' },
  REVOKED: { label: 'ถูกถอนสิทธิ์', reason: 'สิทธิ์ตามรายการนี้ถูกถอนแล้ว จึงเข้าถึงอะไรไม่ได้ และแก้ไขไม่ได้' },
  EXPIRED: { label: 'สิทธิ์หมดอายุ', reason: 'สิทธิ์ตามรายการนี้หมดอายุแล้ว จึงเข้าถึงอะไรไม่ได้ และแก้ไขจากหน้านี้ไม่ได้' },
}

/** Null for an ACTIVE row; anything else, unknown values included, is not access. */
export function inactiveState(membership) {
  if (membership.accessState === 'ACTIVE') return null
  return INACTIVE[membership.accessState] || { label: 'ไม่ได้ใช้งาน', reason: 'รายการนี้ไม่ได้ใช้งาน จึงแก้ไขจากหน้านี้ไม่ได้' }
}

export function domainSummary(membership) {
  const inactive = inactiveState(membership)
  if (inactive) return inactive.label
  if (membership.role === 'OWNER') return 'ทุกโดเมน'
  const labels = DOMAINS.filter((domain) => membership.domainKeys.includes(domain.key)).map((domain) => domain.label)
  return labels.length ? labels.join(', ') : 'ยังไม่เห็นโดเมนใด'
}

/** A tenant-wide Membership has no Business; it is listed but not edited here. */
export function scopeLabel(membership) {
  return membership.business?.name || 'สมาชิกระดับองค์กร'
}

/** `all` is every listed row; the two roles count only rows that are active. */
export function memberCounts(memberships) {
  const active = memberships.filter((row) => !inactiveState(row))
  const owners = active.filter((row) => row.role === 'OWNER').length
  return { all: memberships.length, OWNER: owners, MEMBER: active.length - owners, INACTIVE: memberships.length - active.length }
}

/** Ids of the rows the search text and the role chip leave on screen. */
export function matchingMemberIds(memberships, { query = '', role = 'all' } = {}) {
  const text = query.trim().toLocaleLowerCase('th')
  return new Set(memberships
    .filter((row) => role === 'all' || (role === 'INACTIVE' ? Boolean(inactiveState(row)) : !inactiveState(row) && row.role === role))
    .filter((row) => !text || [row.person?.displayName, row.person?.code].some((value) => String(value || '').toLocaleLowerCase('th').includes(text)))
    .map((row) => row.id))
}

/** The roster spans more than one Business, so each row has to name its own. */
export function spansBusinesses(memberships) {
  return new Set(memberships.filter((row) => row.business).map((row) => row.business.id)).size > 1
}
