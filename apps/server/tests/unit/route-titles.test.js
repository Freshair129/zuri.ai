// @req FR-044 — each top-level owner route carries its own Thai page title.
// @tested tests/unit/route-titles.test.js
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROUTES = [
  'src/app/(pm)/overview',
  'src/app/(pm)/projects',
  'src/app/(pm)/work',
  'src/app/(pm)/execution',
  'src/app/(pm)/timeline',
  'src/app/(pm)/milestones',
  'src/app/(pm)/dependencies',
  'src/app/(entry)/businesses',
]
const THAI = /[฀-๿]/

describe('top-level route titles', () => {
  const titles = ROUTES.map((dir) => {
    const source = readFileSync(resolve(process.cwd(), dir, 'layout.jsx'), 'utf8')
    expect(source).not.toContain("'use client'")
    const match = /title: '([^']+)'/.exec(source)
    expect(match, dir).toBeTruthy()
    return match[1]
  })

  it('are Thai and branded', () => {
    for (const title of titles) {
      expect(title).toMatch(THAI)
      expect(title.endsWith('— Zuri')).toBe(true)
    }
  })

  it('are all different from each other and from the root title', () => {
    expect(new Set(titles).size).toBe(titles.length)
    const root = readFileSync(resolve(process.cwd(), 'src/app/layout.jsx'), 'utf8')
    for (const title of titles) expect(root).not.toContain(`title: '${title}`)
  })
})
