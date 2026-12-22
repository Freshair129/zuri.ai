import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commerceRefusalMessage } from '@/lib/commerce-refusal-ui'
import { countBusinessMembers } from '@/modules/business/application/first-run-checklist'

// @req FR-014, FR-060, FR-166, FR-293
const src = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('demo walkthrough findings', () => {
  it('explains an unpaid order in Thai and leaves unknown codes to the caller', () => {
    expect(commerceRefusalMessage('COMMERCE_SETTLEMENT_NOT_VERIFIED')).toContain('ยังปิดออเดอร์ไม่ได้')
    expect(commerceRefusalMessage('SOMETHING_ELSE')).toBeNull()
  })

  it('counts members of this Business only, the viewer once', () => {
    const rows = [
      { businessId: null, personId: 'owner' },
      { businessId: 'b1', personId: 'owner' },
      { businessId: 'b1', personId: 'mate' },
      { businessId: 'b2', personId: 'other' },
    ]
    expect(countBusinessMembers(rows, { businessId: 'b1', viewerId: 'owner' })).toBe(2)
    expect(countBusinessMembers(rows, { businessId: 'b3', viewerId: 'owner' })).toBe(1)
    expect(countBusinessMembers(null, { businessId: 'b1', viewerId: 'owner' })).toBeUndefined()
  })

  it('does not count a member whose Membership gives no access', () => {
    const row = (personId, accessState) => ({ businessId: 'b1', personId, accessState })
    const rows = [row('owner', 'ACTIVE'), row('gone', 'REVOKED'), row('paused', 'SUSPENDED'), row('late', 'EXPIRED'), row('asked', 'PENDING')]
    expect(countBusinessMembers(rows, { businessId: 'b1', viewerId: 'owner' })).toBe(1)
    expect(countBusinessMembers([...rows, row('mate', 'ACTIVE')], { businessId: 'b1', viewerId: 'owner' })).toBe(2)
  })

  it('shows a notice to non-operators on the installation-wide pages', () => {
    for (const page of ['audit', 'backup']) {
      expect(src(`src/app/(pm)/${page}/page.jsx`)).toContain('viewer.data?.isOperator === false')
    }
  })
})
