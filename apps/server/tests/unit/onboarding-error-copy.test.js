import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  INVITE_ERROR_GENERIC,
  describeOnboardingError,
  onboardingErrorCode,
} from '@/modules/identity/onboarding-error-copy'
import OnboardingErrorNote from '@/modules/identity/ui/OnboardingErrorNote'

// @req FR-066, FR-067, FR-122 — failures read as plain Thai; the machine code
//   stays available only in a collapsed technical note.
// @spec BR-016, SEC-014
// @tested tests/unit/onboarding-error-copy.test.js

globalThis.React = React

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('describeOnboardingError', () => {
  it('maps the generic invite refusal to Thai text without the raw code', () => {
    const result = describeOnboardingError(Object.assign(new Error('INVALID_OR_EXPIRED_INVITE'), { status: 400 }))
    expect(result.message).toBe(INVITE_ERROR_GENERIC)
    expect(result.message).not.toContain('INVALID_OR_EXPIRED_INVITE')
    expect(result.technical).toBe('INVALID_OR_EXPIRED_INVITE')
  })

  it('keeps FR-067\'s single generic refusal: it never says which failure it was', () => {
    expect(INVITE_ERROR_GENERIC).not.toMatch(/ไม่พบ|ถูกเพิกถอน/)
  })

  it('reads the code from error.code as well as error.message', () => {
    expect(onboardingErrorCode({ code: 'PHONE_REQUIRED', message: 'x' })).toBe('PHONE_REQUIRED')
    expect(onboardingErrorCode(new Error('FIRST_NAME_REQUIRED'))).toBe('FIRST_NAME_REQUIRED')
    expect(onboardingErrorCode(new Error('Validation failed: phone: Too small'))).toBe('')
    expect(onboardingErrorCode(undefined)).toBe('')
  })

  it('gives every code the onboarding services can raise a Thai sentence of its own', () => {
    const codes = new Set()
    for (const file of ['src/modules/identity/onboarding-service.js', 'src/modules/identity/workspace-membership-service.js']) {
      const source = read(file)
      for (const match of source.matchAll(/failure\(\d{3}, '([A-Z][A-Z_]+)'\)/g)) codes.add(match[1])
      for (const match of source.matchAll(/GENERIC_INVITE_REFUSAL = '([A-Z][A-Z_]+)'/g)) codes.add(match[1])
    }
    // Plain-text messages such as 'Workspace not found' are not codes.
    expect(codes.size).toBeGreaterThan(5)
    const fallback = describeOnboardingError(new Error('SOMETHING_NOBODY_MAPPED')).message
    // INVITE_ROLE_NOT_ALLOWED / TARGET_PERSON_INVALID / INVITE_NOT_PENDING belong to owner-side
    // admin screens that render their own copy; only the entry-flow codes are required here.
    const entryFlow = ['INVALID_OR_EXPIRED_INVITE', 'FIRST_NAME_REQUIRED', 'LAST_NAME_REQUIRED', 'PHONE_REQUIRED',
      'WORKSPACE_NAME_REQUIRED', 'PROFILE_REQUIRED', 'AUTH_REQUIRED', 'PORTFOLIO_CODE_EXHAUSTED']
    for (const code of entryFlow) {
      expect(codes, `${code} is no longer raised by the services`).toContain(code)
      const { message } = describeOnboardingError(new Error(code))
      expect(message, `${code} has no sentence of its own`).not.toBe(fallback)
      expect(message).toMatch(/[฀-๿]/)
      expect(message).not.toContain(code)
    }
  })

  it('falls back to a Thai sentence for unmapped English server text and keeps only a status as technical detail', () => {
    const error = Object.assign(new Error('Business access denied'), { status: 400 })
    const result = describeOnboardingError(error)
    expect(result.message).toMatch(/[฀-๿]/)
    expect(result.message).not.toContain('denied')
    expect(result.technical).toBe('HTTP 400')
  })

  it('treats a 401 as an expired session and a network failure as a generic Thai sentence', () => {
    expect(describeOnboardingError(Object.assign(new Error('x'), { status: 401 })).message).toContain('เข้าสู่ระบบ')
    const network = describeOnboardingError(new TypeError('Failed to fetch'))
    expect(network.message).toMatch(/[฀-๿]/)
    expect(network.technical).toBe('')
  })
})

describe('OnboardingErrorNote', () => {
  it('shows the Thai message and tucks the code inside a collapsed details element', () => {
    const html = renderToStaticMarkup(createElement(OnboardingErrorNote, {
      prefix: 'ใช้รหัสเชิญไม่สำเร็จ',
      message: INVITE_ERROR_GENERIC,
      technical: 'INVALID_OR_EXPIRED_INVITE',
    }))
    expect(html).toContain('role="alert"')
    expect(html).toContain('ใช้รหัสเชิญไม่สำเร็จ: ')
    expect(html).toContain('<details')
    expect(html).not.toContain('<details open')
    expect(html).toContain('รายละเอียดทางเทคนิค')
    // The code appears only after the collapsed summary, never in the headline paragraph.
    const headline = html.slice(0, html.indexOf('<details'))
    expect(headline).not.toContain('INVALID_OR_EXPIRED_INVITE')
  })

  it('renders no details element when there is nothing technical to show', () => {
    const html = renderToStaticMarkup(createElement(OnboardingErrorNote, { message: 'ข้อความ' }))
    expect(html).not.toContain('<details')
  })
})

describe('waiting room and profile pages use the Thai mapping', () => {
  it('never interpolates err.message into what a person reads', () => {
    for (const file of ['src/app/(entry)/waiting-room/page.jsx', 'src/app/(entry)/onboarding/profile/page.jsx']) {
      const source = read(file)
      expect(source, file).toContain('describeOnboardingError')
      expect(source, file).not.toMatch(/\$\{err\.message\}/)
      expect(source, file).not.toMatch(/setError\(err\.message\)/)
    }
  })
})
