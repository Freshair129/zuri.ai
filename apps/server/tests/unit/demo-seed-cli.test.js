import { describe, expect, it, vi } from 'vitest'
import { describeTarget, main, parseArgs } from '../../scripts/demo-seed.mjs'

describe('demo seed CLI', () => {
  it('parses flags and values', () => {
    expect(parseArgs(['--', '--owner-email', 'owner@example.invalid', '--apply', '--confirm-target', 'localhost:5432/zuri']))
      .toEqual({ apply: true, ownerEmail: 'owner@example.invalid', confirmTarget: 'localhost:5432/zuri' })
  })

  it('accepts the opt-in --reconcile flag and defaults it off', () => {
    expect(parseArgs(['--owner-email', 'owner@example.invalid'])).toEqual({ apply: false, ownerEmail: 'owner@example.invalid' })
    expect(parseArgs(['--owner-email', 'owner@example.invalid', '--reconcile'])).toEqual({ apply: false, ownerEmail: 'owner@example.invalid', reconcile: true })
    expect(() => parseArgs(['--reconcile=yes'])).toThrow()
  })

  it.each([
    'file:./dev.db',
    'postgresql://u:p@db.pooler.supabase.com:5432/zuri',
    'postgresql://u:p@db.xxxx.supabase.co:5432/zuri',
  ])('refuses unsafe target %s', (url) => {
    expect(() => describeTarget(url)).toThrow()
  })

  it('returns a credential free PostgreSQL target', () => {
    expect(describeTarget('postgresql://u:p@localhost:5432/zuri')).toBe('localhost:5432/zuri')
  })

  it('logs the dry-run target before the result and never logs the password', async () => {
    const log = vi.fn()
    const password = 'private-password-123'
    const db = { business: { findUnique: async () => null }, person: { findFirst: async () => null }, workspaceMembership: { findFirst: async () => null }, project: { findUnique: async () => null }, workstream: { findUnique: async () => null }, workItem: { findUnique: async () => null }, inventoryCategory: { findUnique: async () => null }, productMaster: { findUnique: async () => null }, product: { findUnique: async () => null }, customer: { findUnique: async () => null } }
    await main(['--owner-email', 'demo@example.invalid'], {
      DATABASE_URL: 'postgresql://u:p@localhost:5432/zuri',
      ZURI_DEMO_OWNER_PASSWORD: password,
    }, { db, log })
    expect(log.mock.calls[0][0]).toContain('demo-seed.target')
    expect(log.mock.calls[0][0]).toContain('localhost:5432/zuri')
    expect(log.mock.calls[1][0]).toContain('demo-seed.result')
    expect(log.mock.calls[1][0]).toContain('wouldReconcile')
    expect(log.mock.calls.map(([line]) => line).join('\n')).not.toContain(password)
  })

  it('refuses apply before touching the database when confirmation differs', async () => {
    const db = new Proxy({}, { get() { throw new Error('DATABASE_TOUCHED') } })
    await expect(main(['--owner-email', 'demo@example.invalid', '--apply', '--confirm-target', 'wrong'], {
      DATABASE_URL: 'postgresql://u:p@localhost:5432/zuri', ZURI_DEMO_OWNER_PASSWORD: 'private-password-123',
    }, { db, log: vi.fn() })).rejects.toMatchObject({ code: expect.stringContaining('DEMO_SEED_CONFIRM_TARGET_MISMATCH') })
  })

  it('requires owner credentials', async () => {
    await expect(main(['--owner-email', 'demo@example.invalid'], {
      DATABASE_URL: 'postgresql://u:p@localhost:5432/zuri',
    }, { db: {}, log: vi.fn() })).rejects.toMatchObject({ code: expect.stringContaining('DEMO_SEED_OWNER_CREDENTIALS_REQUIRED') })
  })
})
