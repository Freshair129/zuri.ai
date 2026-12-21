// @req FR-017 — the objective wizard's "ตรวจสอบ + พรีวิว" button must send the real plan.
// @spec BR-009 — the dry run receives the plan envelope, never a DOM/React event.
// @tested tests/unit/project-wizard-preview-click.test.js
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync('src/app/(pm)/projects/new/page.jsx', 'utf8')

describe('project wizard preview button', () => {
  it('does not pass runDry straight to onClick', () => {
    // runDry(plan = envelope) takes an optional plan. Handing it to onClick makes the
    // click event the plan: JSON.stringify of a React event throws, the error was only
    // rendered on step 3, and the wizard silently stopped at step 2 with no request sent.
    expect(source).not.toMatch(/onClick=\{\s*runDry\s*\}/)
    expect(source).toMatch(/onClick=\{\(\)\s*=>\s*runDry\(\)\s*\}/)
  })

  it('shows a failed preview on the step where the user clicked', () => {
    expect(source).toMatch(/step === 1 && errors/)
  })
})
