import { describe, expect, it } from 'vitest'
import { suggestNamesFromDisplayName } from '@/modules/identity/profile-name-suggestion'

// @req FR-066, FR-122 — first/last name are suggested from the signup display name.
// @spec ADR-027
// @tested tests/unit/profile-name-suggestion.test.js

describe('suggestNamesFromDisplayName', () => {
  it('splits "ชื่อ นามสกุล" on the first run of whitespace', () => {
    expect(suggestNamesFromDisplayName('วรรณภา ใจดี')).toEqual({ firstName: 'วรรณภา', lastName: 'ใจดี' })
    expect(suggestNamesFromDisplayName('  Ada   King  Lovelace ')).toEqual({ firstName: 'Ada', lastName: 'King Lovelace' })
  })

  it('offers only a first name for a single word', () => {
    expect(suggestNamesFromDisplayName('ผู้รอทดสอบ')).toEqual({ firstName: 'ผู้รอทดสอบ', lastName: '' })
  })

  it('suggests nothing for an empty or address-like value', () => {
    for (const value of ['', '   ', undefined, null, 'someone@example.com']) {
      expect(suggestNamesFromDisplayName(value)).toEqual({ firstName: '', lastName: '' })
    }
  })
})
