import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// @req FR-066, FR-122 — the profile setup form names what is missing and checks
//   the telephone number as a Thai number; the service still enforces every rule.
// @req FR-038 — the account profile page hides internal identifiers and wording.
// @spec ADR-027, BR-016, SDD-017
// @tested tests/unit/onboarding-profile-page.test.js

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')
const page = read('src/app/(entry)/onboarding/profile/page.jsx')
const account = read('src/app/(pm)/profile/page.jsx')
const mfa = read('src/modules/identity/ui/MfaSecurityCard.jsx')

describe('FR-122 onboarding profile form', () => {
  it('validates the phone number as a Thai number before posting', () => {
    expect(page).toContain('validateThaiPhone(phone)')
    expect(page.indexOf('missing.length > 0')).toBeLessThan(page.indexOf("api('/api/onboarding/profile'"))
  })

  it('sends the phone exactly as typed (trimmed); normalising is display-only', () => {
    expect(page).toContain('phone: phone.trim()')
    expect(page).not.toMatch(/phone:\s*validateThaiPhone|phone:\s*[a-z]+\.national/)
  })

  it('no longer greys the submit button out silently: it names the missing fields instead', () => {
    expect(page).not.toMatch(/disabled=\{[^}]*(firstName|lastName|phone)/)
    expect(page).toContain('profile-missing-hint')
    expect(page).toContain('ยังต้องกรอกให้ครบ')
    expect(page).toContain("FIELD_LABELS = { firstName: 'ชื่อ', lastName: 'นามสกุล', phone: 'เบอร์โทรศัพท์' }")
  })

  it('uses Thai inline messages, not browser tooltips', () => {
    expect(page).toMatch(/<form[^>]*\bnoValidate\b/)
    expect(page).not.toMatch(/^\s+required\s*$/m)
  })

  it('keeps the labels the e2e journeys address the fields by', () => {
    for (const label of ['ชื่อ *', 'นามสกุล *', 'เบอร์โทรศัพท์ *']) expect(page).toContain(label)
  })

  it('prefills first and last name from the signup display name already in the state answer', () => {
    expect(page).toContain('suggestNamesFromDisplayName(state.data.profile.displayName)')
    // No new request is introduced for it.
    expect(page.match(/useFetch\(/g)).toHaveLength(1)
  })

  it('documents that phone stays required and why', () => {
    expect(page).toContain('phone stays REQUIRED')
    const service = read('src/modules/identity/onboarding-service.js')
    expect(service).toContain("throw failure(400, 'PHONE_REQUIRED')")
  })
})

describe('FR-038 account profile page', () => {
  it('does not render the internal person code or developer wording', () => {
    expect(account).not.toContain('principal.code')
    expect(account).not.toContain('Resolved from the viewer gate')
    expect(account).not.toContain('PSN')
    expect(mfa).not.toContain('Provider key')
    expect(mfa).not.toContain('step-up')
  })

  it('is written in Thai', () => {
    for (const text of ['โปรไฟล์ของฉัน', 'บัญชี', 'ภาษา', 'การเชื่อมต่อ LINE', 'เชื่อมต่อ LINE แล้ว']) {
      expect(account).toContain(text)
    }
    expect(account).not.toContain('My profile')
    expect(account).not.toContain('Unable to load profile')
  })
})
