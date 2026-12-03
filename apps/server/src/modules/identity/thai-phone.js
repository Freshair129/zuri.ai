// @req FR-122 — the telephone number a person states at profile setup. This
//   module is the *presentation-side* check: it tells the person, before they
//   submit, that what they typed is not a Thai telephone number. It never
//   changes what is stored — the profile service still receives the trimmed
//   text the person typed (`completeProfile` is unchanged), and `format` below
//   is applied only when displaying it back.
// @spec ADR-027, BR-016
// @tested tests/unit/thai-phone.test.js

/**
 * Accepted shapes, after separators (space, dash, dot, parentheses) are removed:
 *
 *  - Thai mobile, national form:  0[689]XXXXXXXX      (10 digits)
 *  - Thai landline, national form: 0[2-7]XXXXXXX      (9 digits; 02 = Bangkok)
 *  - the same two with the trunk 0 replaced by the country code: +66 / 0066 / 66
 *
 * Nothing else is accepted: letters, a bare 7-digit local number, an extension,
 * or a foreign number. A person who needs another shape is not blocked by the
 * server — this is a guard for the common typo ("abc", a missing digit), not a
 * numbering-plan authority.
 */
const MOBILE = /^0[689]\d{8}$/
const LANDLINE = /^0[2-7]\d{7}$/

export const PHONE_ERROR_FORMAT = 'เบอร์โทรศัพท์ไม่ถูกต้อง กรุณากรอกเบอร์ไทย เช่น 081-234-5678 หรือ +66 81 234 5678'
export const PHONE_ERROR_MISSING = 'กรุณากรอกเบอร์โทรศัพท์'

/**
 * Reduce what was typed to national digits (`0XXXXXXXXX`), or `null` when it
 * contains anything other than digits and the usual separators.
 */
function toNationalDigits(raw) {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text) return null
  // Only digits, separators and one optional leading plus are allowed; letters
  // and every other symbol mean this is not a number at all.
  if (!/^\+?[\d\s\-.()]+$/.test(text)) return null
  const hasPlus = text.startsWith('+')
  let digits = text.replace(/\D/g, '')
  if (hasPlus || digits.startsWith('66') || digits.startsWith('0066')) {
    if (digits.startsWith('0066')) digits = digits.slice(4)
    else if (digits.startsWith('66')) digits = digits.slice(2)
    else if (hasPlus) return null // "+" with a country code other than 66
    // `+66 (0) 81 …` writes the trunk zero as well; tolerate exactly that.
    if (digits.startsWith('0')) digits = digits.slice(1)
    digits = `0${digits}`
  }
  return digits
}

/**
 * @param {string} raw what the person typed
 * @returns {{ ok: true, national: string, display: string } | { ok: false, message: string }}
 */
export function validateThaiPhone(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, message: PHONE_ERROR_MISSING }
  const national = toNationalDigits(raw)
  if (!national || !(MOBILE.test(national) || LANDLINE.test(national))) {
    return { ok: false, message: PHONE_ERROR_FORMAT }
  }
  return { ok: true, national, display: groupNational(national) }
}

function groupNational(national) {
  if (national.length === 10) return `${national.slice(0, 3)}-${national.slice(3, 6)}-${national.slice(6)}`
  // 9 digits: 02-XXX-XXXX (Bangkok) and 0XX-XXX-XXX elsewhere.
  if (national.startsWith('02')) return `${national.slice(0, 2)}-${national.slice(2, 5)}-${national.slice(5)}`
  return `${national.slice(0, 3)}-${national.slice(3, 6)}-${national.slice(6)}`
}

/**
 * Display-only normalisation for a stored value. A value that is not a valid
 * Thai number (older rows, numbers typed before this check existed, test data
 * such as `0000000000`) is returned exactly as stored — the display layer must
 * never hide or rewrite data it cannot vouch for.
 */
export function formatThaiPhoneForDisplay(stored) {
  if (typeof stored !== 'string' || !stored.trim()) return ''
  const result = validateThaiPhone(stored)
  return result.ok ? result.display : stored.trim()
}
