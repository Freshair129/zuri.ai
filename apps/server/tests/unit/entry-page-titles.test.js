import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// @req FR-044, FR-046, FR-066, FR-104, FR-120, FR-038 — each entry/account page
//   has its own tab title instead of the one inherited from the root layout.
// @spec ADR-015, ADR-027
// @tested tests/unit/entry-page-titles.test.js

const LAYOUTS = {
  'src/app/login/layout.jsx': 'เข้าสู่ระบบ — Zuri',
  'src/app/signup/layout.jsx': 'สมัครสมาชิก — Zuri',
  'src/app/reset-password/layout.jsx': 'ตั้งรหัสผ่านใหม่ — Zuri',
  'src/app/(entry)/onboarding/layout.jsx': 'ตั้งค่าโปรไฟล์ — Zuri',
  'src/app/(entry)/waiting-room/layout.jsx': 'ห้องรอคำเชิญ — Zuri',
  'src/app/(pm)/profile/layout.jsx': 'โปรไฟล์ของฉัน — Zuri',
}

describe('per-page tab titles', () => {
  for (const [file, title] of Object.entries(LAYOUTS)) {
    it(`${file} sets "${title}" from a server layout`, () => {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8')
      expect(source).toContain(`export const metadata = { title: '${title}' }`)
      // A layout carrying metadata must be a server component.
      expect(source).not.toMatch(/^\s*['"]use client['"]/m)
      // And it must not add chrome: it returns its children untouched.
      expect(source).toContain('return children')
    })
  }

  it('titles are distinct from each other and from the root title', () => {
    const root = readFileSync(resolve(process.cwd(), 'src/app/layout.jsx'), 'utf8')
    const titles = Object.values(LAYOUTS)
    expect(new Set(titles).size).toBe(titles.length)
    for (const title of titles) expect(root).not.toContain(`title: '${title}'`)
  })
})
