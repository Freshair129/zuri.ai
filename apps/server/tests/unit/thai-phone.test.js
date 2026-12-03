import { describe, expect, it } from 'vitest'
import {
  PHONE_ERROR_FORMAT,
  PHONE_ERROR_MISSING,
  formatThaiPhoneForDisplay,
  validateThaiPhone,
} from '@/modules/identity/thai-phone'

// @req FR-122 — the telephone number a person states at profile setup is checked
//   as a Thai number before submit; storage and the server contract are unchanged.
// @spec ADR-027, BR-016
// @tested tests/unit/thai-phone.test.js

describe('validateThaiPhone', () => {
  it.each([
    ['0812345678', '0812345678', '081-234-5678'],
    ['081-234-5678', '0812345678', '081-234-5678'],
    ['081 234 5678', '0812345678', '081-234-5678'],
    ['(081) 234.5678', '0812345678', '081-234-5678'],
    ['0912345678', '0912345678', '091-234-5678'],
    ['0612345678', '0612345678', '061-234-5678'],
    ['+66 81 234 5678', '0812345678', '081-234-5678'],
    ['+66812345678', '0812345678', '081-234-5678'],
    ['66812345678', '0812345678', '081-234-5678'],
    ['0066812345678', '0812345678', '081-234-5678'],
    ['+66 (0) 81 234 5678', '0812345678', '081-234-5678'],
    ['02-123-4567', '021234567', '02-123-4567'],
    ['+66 2 123 4567', '021234567', '02-123-4567'],
    ['053-123-456', '053123456', '053-123-456'],
    ['  0812345678  ', '0812345678', '081-234-5678'],
  ])('accepts %s', (raw, national, display) => {
    expect(validateThaiPhone(raw)).toEqual({ ok: true, national, display })
  })

  it.each([
    ['abc'],
    ['0812345'], // too short
    ['08123456789'], // too long
    ['0112345678'], // 01 is not a Thai prefix
    ['0512345678'], // 10 digits but 05 is landline-length only
    ['081-234-567a'],
    ['+1 415 555 0100'], // not +66
    ['+44 20 7946 0958'],
    ['1234567890'],
    ['081 234 5678 ext 5'],
    ['--'],
  ])('rejects %s with the Thai format message', (raw) => {
    expect(validateThaiPhone(raw)).toEqual({ ok: false, message: PHONE_ERROR_FORMAT })
  })

  it('reports an empty value as missing rather than malformed', () => {
    for (const raw of ['', '   ', undefined, null, 5]) {
      expect(validateThaiPhone(raw)).toEqual({ ok: false, message: PHONE_ERROR_MISSING })
    }
  })

  it('writes both messages in Thai', () => {
    expect(PHONE_ERROR_FORMAT).toMatch(/[฀-๿]/)
    expect(PHONE_ERROR_MISSING).toMatch(/[฀-๿]/)
  })
})

describe('formatThaiPhoneForDisplay', () => {
  it('groups a valid number for display only', () => {
    expect(formatThaiPhoneForDisplay('0812345678')).toBe('081-234-5678')
    expect(formatThaiPhoneForDisplay('+66812345678')).toBe('081-234-5678')
  })

  it('returns a value it cannot vouch for exactly as stored, never hiding or rewriting it', () => {
    expect(formatThaiPhoneForDisplay('0000000000')).toBe('0000000000')
    expect(formatThaiPhoneForDisplay(' abc ')).toBe('abc')
    expect(formatThaiPhoneForDisplay('')).toBe('')
    expect(formatThaiPhoneForDisplay(null)).toBe('')
  })
})
