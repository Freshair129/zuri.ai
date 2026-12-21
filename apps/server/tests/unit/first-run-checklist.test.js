import { describe, it, expect } from 'vitest'
import { buildFirstRunChecklist } from '@/modules/business/application/first-run-checklist'

// @req FR-060
// @spec SDD-033
// @tested tests/unit/first-run-checklist.test.js

describe('buildFirstRunChecklist', () => {
  it('shows every step undone for a brand-new Business', () => {
    const c = buildFirstRunChecklist({ projectCount: 0, productCount: 0, lineAccountCount: 0, memberCount: 1 })
    expect(c.visible).toBe(true)
    expect(c.total).toBe(4)
    expect(c.doneCount).toBe(0)
    expect(c.steps.map((s) => s.href)).toEqual(['/projects/new', '/inventory', '/line-oa/connections', '/platform/users'])
  })

  it('marks steps done from counts and stays visible while any remain', () => {
    const c = buildFirstRunChecklist({ projectCount: 2, productCount: 0, lineAccountCount: 1, memberCount: 2 })
    expect(c.steps.filter((s) => s.done).map((s) => s.id)).toEqual(['create-project', 'connect-line', 'invite-teammate'])
    expect(c.visible).toBe(true)
  })

  it('hides when every step is done', () => {
    const c = buildFirstRunChecklist({ projectCount: 1, productCount: 3, lineAccountCount: 1, memberCount: 5 })
    expect(c.doneCount).toBe(4)
    expect(c.visible).toBe(false)
  })

  it('omits steps whose count is unknown instead of guessing', () => {
    const c = buildFirstRunChecklist({ projectCount: 0, productCount: undefined, lineAccountCount: null, memberCount: NaN })
    expect(c.steps.map((s) => s.id)).toEqual(['create-project'])
  })

  it('is hidden when nothing is known', () => {
    expect(buildFirstRunChecklist({}).visible).toBe(false)
    expect(buildFirstRunChecklist().visible).toBe(false)
  })

  it('does not count the owner alone as a teammate', () => {
    const c = buildFirstRunChecklist({ memberCount: 1 })
    expect(c.steps[0].done).toBe(false)
  })
})
