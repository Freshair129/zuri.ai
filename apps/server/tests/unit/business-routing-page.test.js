import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const page = readFileSync(resolve(process.cwd(), 'src/app/(entry)/businesses/page.jsx'), 'utf8')

// @req FR-044 — Business Routing is the viewer-authorized pre-shell selection boundary.
// @spec ADR-015, SDD-022
// @tested tests/unit/business-routing-page.test.js

describe('FR-044 Business Routing page', () => {
  it('resolves the authorized entry read model through one shared fetch hook', () => {
    expect(page).toContain("useFetch('/api/entry')")
    expect(page).not.toContain("useFetch('/api/viewer')")
    expect(page).not.toContain("useFetch('/api/scope')")
    expect(page).toContain('BusinessRoutingShell')
  })

  it('persists Business selection in ScopeContext before entering Overview', () => {
    expect(page).toContain('scope.select({ portfolioId: business.portfolio?.id || null, businessId: business.id })')
    expect(page).toContain("router.push('/overview')")
  })

  it('renders no Portfolio/Tenant wording or codes, and keeps them non-selectable', () => {
    expect(page).not.toContain('Portfolio:')
    expect(page).not.toContain('Tenant:')
    expect(page).not.toContain('{tenant.code}')
    expect(page).toContain('ธุรกิจของคุณ')
    expect(page).not.toContain('Select a portfolio')
    expect(page).not.toContain('onClick={() => scope.select({ portfolioId:')
  })

  it('offers a separate same-Tenant create path only for the server-derived owner capability', () => {
    expect(page).toContain('business.canCreateBusiness')
    expect(page).toContain("api('/api/scope'")
    expect(page).toContain("entity: 'business'")
    expect(page).toContain('tenantId: tenant.id')
    expect(page).toContain('สร้างธุรกิจใหม่')
    expect(page).not.toContain("entity: 'businessInGroup'")
  })
})
