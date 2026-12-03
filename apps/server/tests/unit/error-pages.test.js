// @req FR-044 — recovery pages (error, 404, global error) are Thai, sit outside the
//   BusinessShell and never print the underlying error.
// @spec ADR-015, SDD-022
// @tested tests/unit/error-pages.test.js

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')
const PAGES = ['src/app/error.jsx', 'src/app/not-found.jsx', 'src/app/global-error.jsx']
const THAI = /[\u0E00-\u0E7F]/

describe('custom error pages', () => {
  it.each(PAGES)('%s is Thai and links back home and to login', (file) => {
    const src = read(file)
    expect(src).toMatch(THAI)
    expect(src).toContain('href="/"')
    expect(src).toContain('href="/login"')
  })

  it.each(['src/app/error.jsx', 'src/app/global-error.jsx'])('%s never renders the error message or stack', (file) => {
    const src = read(file)
    expect(src).not.toMatch(/error\??\.(message|stack)/)
    expect(src).toContain('error?.digest')
    expect(src).toContain("'use client'")
  })

  it('global-error brings its own html/body', () => {
    const src = read('src/app/global-error.jsx')
    expect(src).toContain('<html lang="th">')
    expect(src).toContain('<body')
  })
})

describe('unknown Project id', () => {
  it('renders the styled Thai not-found page with navigation, outside the PM shell', () => {
    const src = read('src/components/layouts/ProjectNotFound.jsx')
    expect(src).toMatch(THAI)
    expect(src).toContain('href="/projects"')
    expect(src).toContain('href="/overview"')
    expect(src).toContain('EntryShell')
    expect(src).not.toContain('Project not found')
    const guard = read('src/components/layouts/BusinessShellGuard.jsx')
    expect(guard).toContain('<ProjectNotFound />')
    expect(guard).not.toContain('not present in the current scope')
  })
})

describe('shell copy', () => {
  it('root layout is Thai and has no internal branding', () => {
    const src = read('src/app/layout.jsx')
    expect(src).toContain('<html lang="th">')
    expect(src).not.toMatch(/local-first/i)
  })

  it('login and signup carry no EtohGroup branding and login is Thai', () => {
    for (const f of ['src/app/login/page.jsx', 'src/app/signup/page.jsx']) {
      expect(read(f)).not.toMatch(/etohgroup/i)
    }
    const login = read('src/app/login/page.jsx')
    expect(login).toContain('เข้าสู่ระบบ Zuri')
    expect(login).not.toContain('Sign in')
  })
})
