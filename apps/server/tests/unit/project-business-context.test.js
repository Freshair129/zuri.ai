// @req FR-043 - Project detail context names Business first and Space second.
// @spec ADR-014, SDD-021
// @tested tests/unit/project-business-context.test.js
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'

const source = fs.readFileSync('src/app/(pm)/projects/[projectId]/page.jsx', 'utf8')

describe('Project Business context', () => {
  it('renders Business as the primary context and Space as secondary metadata', () => {
    // The Business name leads the header; the fallback is Thai owner copy.
    expect(source).toContain("p.business?.name || 'โปรเจกต์ร่วม'")
    // The internal workspace code ("Space: WS-X") is no longer shown to owners (demo QA finding):
    // it must not return as the eyebrow or as a "Space:" line.
    expect(source).not.toContain('Space: ${p.workspace?.code')
    expect(source).not.toContain('eyebrow={`${p.workspace?.code ||')
  })
})
