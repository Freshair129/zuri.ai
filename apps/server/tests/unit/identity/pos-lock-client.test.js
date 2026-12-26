// @req FR-301 — the pending cart survives, and the shell guard keeps a locked
// counter on the lock screen and a PIN Session on the counter's pages.
// @spec SDD-115, ADR-127
import { describe, expect, it } from 'vitest'
import { readStoredCart, writeStoredCart } from '@/lib/pos-lock-client'
import { resolveBusinessShellDecision } from '@/lib/business-shell-guard'

const memory = () => {
  const map = new Map()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) }
}

describe('stored cart', () => {
  it('is kept per Business and removed once empty and settled', () => {
    const storage = memory()
    writeStoredCart('b-1', { lines: [{ productId: 'p' }], by: 'Somchai' }, storage)
    expect(readStoredCart('b-1', storage)).toMatchObject({ by: 'Somchai' })
    expect(readStoredCart('b-2', storage)).toBeNull()
    writeStoredCart('b-1', { lines: [] }, storage)
    expect(readStoredCart('b-1', storage)).toBeNull()
    writeStoredCart('b-1', { lines: [], unsure: true }, storage)
    expect(readStoredCart('b-1', storage)).toMatchObject({ unsure: true })
  })
  it('ignores damaged storage', () => {
    expect(readStoredCart('b-1', { getItem: () => '{' })).toBeNull()
    expect(readStoredCart('b-1', { getItem: () => '{"lines":1}' })).toBeNull()
  })
})

describe('shell guard', () => {
  const pin = { isPinSession: true, pinCounterBusinessId: 'b-1', visibleBusinessIds: ['b-1'], domainsByBusinessId: { 'b-1': ['commerce', 'inventory'] } }
  const decide = (over) => resolveBusinessShellDecision({ scopeLoaded: true, selection: { businessId: 'b-1' }, businesses: [{ id: 'b-1' }], viewer: pin, ...over })
  it('shows the lock screen instead of the login page', () => {
    expect(decide({ pathname: '/commerce/pos', viewer: null, viewerError: 'SESSION_LOCKED' })).toEqual({ state: 'SESSION_LOCKED' })
  })
  it('keeps a PIN Session on the POS and order pages of its counter', () => {
    expect(decide({ pathname: '/commerce/pos' }).state).toBe('READY')
    expect(decide({ pathname: '/commerce/orders/x' }).state).toBe('READY')
    for (const pathname of ['/overview', '/profile', '/commerce/billing', '/commerce/pos/lock-x']) {
      expect(decide({ pathname })).toMatchObject({ redirect: '/commerce/pos' })
    }
    expect(decide({ pathname: '/commerce/pos', selection: {} })).toEqual({ state: 'SELECT_COUNTER', businessId: 'b-1' })
  })
})
