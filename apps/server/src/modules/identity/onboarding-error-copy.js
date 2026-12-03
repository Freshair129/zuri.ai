// @req FR-066, FR-067, FR-122 — plain-Thai sentences for the codes the
//   onboarding and invite routes answer with. The routes keep answering with
//   their machine codes (their contracts are unchanged); this module is only
//   what a person reads. A code is never shown as the headline — at most it sits
//   in a collapsed technical note so support can still ask for it.
// @spec BR-016, SEC-014
// @tested tests/unit/onboarding-error-copy.test.js

/**
 * FR-067 answers every invite failure — unknown, replayed, revoked, expired —
 * with ONE code on purpose, so this sentence must not narrow it into a guess
 * about which one it was.
 */
export const INVITE_ERROR_GENERIC = 'รหัสเชิญนี้ใช้ไม่ได้ อาจพิมพ์ไม่ครบ หมดอายุ หรือถูกใช้ไปแล้ว กรุณาตรวจสอบรหัสหรือขอรหัสใหม่จากเจ้าของทีม'

const MESSAGES = {
  INVALID_OR_EXPIRED_INVITE: INVITE_ERROR_GENERIC,
  INVITE_TOKEN_REQUIRED: 'กรุณาวางรหัสเชิญก่อนกดใช้รหัส',
  AUTH_REQUIRED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง',
  PROFILE_REQUIRED: 'กรุณาตั้งค่าโปรไฟล์ให้เสร็จก่อน',
  FIRST_NAME_REQUIRED: 'กรุณากรอกชื่อ',
  LAST_NAME_REQUIRED: 'กรุณากรอกนามสกุล',
  PHONE_REQUIRED: 'กรุณากรอกเบอร์โทรศัพท์',
  WORKSPACE_NAME_REQUIRED: 'กรุณากรอกชื่อ Workspace',
  PORTFOLIO_CODE_EXHAUSTED: 'ขณะนี้ระบบสร้าง Workspace ใหม่ไม่ได้ชั่วคราว กรุณาลองอีกครั้งในอีกสักครู่',
  CSRF_INVALID: 'ไม่สามารถยืนยันคำขอได้ กรุณารีเฟรชหน้านี้แล้วลองอีกครั้ง',
  RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองอีกครั้ง',
}

const FALLBACK = 'ดำเนินการไม่สำเร็จ กรุณาลองอีกครั้ง หากยังไม่ได้ผลให้แจ้งผู้ดูแลระบบ'

const CODE_SHAPE = /^[A-Z][A-Z0-9_]{2,63}$/

/** The machine code inside an `api()` error, or `''` when it has none. */
export function onboardingErrorCode(error) {
  const fromCode = typeof error?.code === 'string' ? error.code : ''
  if (CODE_SHAPE.test(fromCode)) return fromCode
  const fromMessage = typeof error?.message === 'string' ? error.message.trim() : ''
  return CODE_SHAPE.test(fromMessage) ? fromMessage : ''
}

/**
 * `{ message, technical }` for an error thrown by `api()`.
 *
 *  - `message` is always Thai and never contains a raw code.
 *  - `technical` is the machine code (or HTTP status text) for the collapsed
 *    "รายละเอียดทางเทคนิค" note, or `''` when there is nothing useful to show.
 *
 * Network failures and unmapped server text fall back to a generic sentence: an
 * English server message is not copy for this audience.
 */
export function describeOnboardingError(error) {
  const code = onboardingErrorCode(error)
  if (code && MESSAGES[code]) return { message: MESSAGES[code], technical: code }
  if (error?.status === 401) return { message: MESSAGES.AUTH_REQUIRED, technical: code || 'HTTP 401' }
  if (error?.status === 429) return { message: MESSAGES.RATE_LIMITED, technical: code || 'HTTP 429' }
  const technical = code || (error?.status ? `HTTP ${error.status}` : '')
  return { message: FALLBACK, technical }
}
