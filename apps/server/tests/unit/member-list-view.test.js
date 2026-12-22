import { describe, expect, it } from 'vitest'
import { DOMAINS } from '@/config/domains'
import { domainSummary, inactiveState, matchingMemberIds, memberCounts, scopeLabel, spansBusinesses, visibleDomainKeys } from '@/modules/identity/member-list-view'

// @req FR-299 — the phone member list's words and filtering.
// @req FR-038 — an owner sees every domain; a member only the keys granted.
// @spec ADR-125 D4
// @tested tests/unit/member-list-view.test.js

const row = (id, role, domainKeys = [], extra = {}) => ({
  id, role, domainKeys, accessState: 'ACTIVE', person: { code: `PER-${id}`, displayName: `คุณ${id}` }, business: { id: 'b1', name: 'ร้าน' }, ...extra,
})

describe('member list view', () => {
  it('opens every domain for an owner and only the granted ones for a member', () => {
    expect(visibleDomainKeys('OWNER', [])).toEqual(DOMAINS.map((domain) => domain.key))
    expect(visibleDomainKeys('MEMBER', ['projects', 'gone'])).toEqual(['projects'])
  })

  it('summarises access in the labels of the domain registry', () => {
    expect(domainSummary(row('a', 'OWNER'))).toBe('ทุกโดเมน')
    expect(domainSummary(row('b', 'MEMBER', [DOMAINS[0].key]))).toBe(DOMAINS[0].label)
    expect(domainSummary(row('c', 'MEMBER'))).toBe('ยังไม่เห็นโดเมนใด')
  })

  it('names a tenant-wide row as an organisation member', () => {
    expect(scopeLabel(row('t', 'MEMBER', [], { business: null }))).toBe('สมาชิกระดับองค์กร')
  })

  it('counts and filters by role, name and person code', () => {
    const rows = [row('ตะวัน', 'OWNER'), row('มะลิ', 'MEMBER'), row('x7', 'MEMBER')]
    expect(memberCounts(rows)).toEqual({ all: 3, OWNER: 1, MEMBER: 2, INACTIVE: 0 })
    expect([...matchingMemberIds(rows, { role: 'MEMBER' })]).toEqual(['มะลิ', 'x7'])
    expect([...matchingMemberIds(rows, { query: ' per-X7 ' })]).toEqual(['x7'])
    expect([...matchingMemberIds(rows, { query: 'มะลิ', role: 'OWNER' })]).toEqual([])
  })

  it('never words a row that is not active as granting anything', () => {
    for (const [accessState, label] of [['PENDING', 'รอเปิดใช้สิทธิ์'], ['SUSPENDED', 'ถูกระงับสิทธิ์'], ['REVOKED', 'ถูกถอนสิทธิ์'], ['EXPIRED', 'สิทธิ์หมดอายุ'], ['LATER_STATE', 'ไม่ได้ใช้งาน'], [undefined, 'ไม่ได้ใช้งาน']]) {
      const owner = row('z', 'OWNER', [DOMAINS[0].key], { accessState })
      expect(inactiveState(owner).label).toBe(label)
      expect(inactiveState(owner).reason).toContain('แก้ไข')
      expect(domainSummary(owner)).toBe(label)
    }
    expect(inactiveState(row('a', 'MEMBER'))).toBeNull()
  })

  it('counts and filters inactive rows apart from current owners and members', () => {
    const rows = [row('o', 'OWNER'), row('m', 'MEMBER'), row('ro', 'OWNER', [], { accessState: 'REVOKED' }), row('sm', 'MEMBER', [], { accessState: 'SUSPENDED' })]
    expect(memberCounts(rows)).toEqual({ all: 4, OWNER: 1, MEMBER: 1, INACTIVE: 2 })
    expect([...matchingMemberIds(rows, { role: 'OWNER' })]).toEqual(['o'])
    expect([...matchingMemberIds(rows, { role: 'MEMBER' })]).toEqual(['m'])
    expect([...matchingMemberIds(rows, { role: 'INACTIVE' })]).toEqual(['ro', 'sm'])
    expect([...matchingMemberIds(rows)]).toHaveLength(4)
  })

  it('knows when rows have to name their Business', () => {
    expect(spansBusinesses([row('a', 'MEMBER'), row('t', 'MEMBER', [], { business: null })])).toBe(false)
    expect(spansBusinesses([row('a', 'MEMBER'), row('b', 'MEMBER', [], { business: { id: 'b2' } })])).toBe(true)
  })
})
