// @req FR-016
// @spec SEC-008, NFR-007, ADR-057
// @tested tests/unit/demo-provision-cli.test.js
import { describe, expect, it, vi } from 'vitest'
import { describeLocalTarget, main, parseArgs } from '../../scripts/demo-provision.mjs'
import { describeProvisionOutcome } from '../../scripts/lib/demo-provision.mjs'

describe('demo provision CLI guard', () => {
  it('parses flags and rejects unknown ones', () => {
    expect(parseArgs(['--', '--email', 'a@example.com', '--apply', '--confirm-target', 'sqlite:dev.db']))
      .toEqual({ apply: true, email: 'a@example.com', confirmTarget: 'sqlite:dev.db' })
    expect(parseArgs(['--email', 'a@example.com'])).toEqual({ apply: false, email: 'a@example.com' })
    expect(() => parseArgs(['--email'])).toThrow()
    expect(() => parseArgs(['--password', 'x'])).toThrow()
  })

  it.each([
    ['sqlite file', 'file:./dev.db', 'sqlite:dev.db'],
    ['loopback postgres', 'postgresql://u:p@localhost:5432/zuri_demo', 'localhost:5432/zuri_demo'],
    ['ipv4 loopback', 'postgres://u:p@127.0.0.1:5433/zuri_demo', '127.0.0.1:5433/zuri_demo'],
  ])('accepts %s without leaking credentials', (_name, url, expected) => {
    expect(describeLocalTarget(url)).toBe(expected)
  })

  it.each([
    '',
    undefined,
    'postgresql://u:p@db.abcd.supabase.co:5432/postgres',
    'postgresql://u:p@aws-0.pooler.supabase.com:6543/postgres',
    'postgresql://u:p@db.internal.example.com:5432/zuri',
    'postgresql://u:p@db:5432/zuri',
    'postgresql://u:p@localhost:5432/zuri_production',
    'file:./prod.db',
    'mysql://u:p@localhost/zuri',
  ])('refuses target %s', (url) => {
    expect(() => describeLocalTarget(url)).toThrow()
  })

  it('refuses before touching the database in production or with a non-local DIRECT_URL', async () => {
    const db = new Proxy({}, { get() { throw new Error('DATABASE_TOUCHED') } })
    const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/zuri' }
    await expect(main(['--email', 'a@example.com'], { ...base, NODE_ENV: 'production' }, { db, log: vi.fn() }))
      .rejects.toMatchObject({ code: expect.stringContaining('TARGET_REFUSED') })
    await expect(main(['--email', 'a@example.com'], { ...base, DIRECT_URL: 'postgresql://u:p@db.x.supabase.co:5432/postgres' }, { db, log: vi.fn() }))
      .rejects.toMatchObject({ code: expect.stringContaining('TARGET_REFUSED') })
  })

  it('requires --confirm-target to match before any database access', async () => {
    const db = new Proxy({}, { get() { throw new Error('DATABASE_TOUCHED') } })
    const log = vi.fn()
    await expect(main(['--email', 'a@example.com', '--apply', '--confirm-target', 'wrong'], { DATABASE_URL: 'file:./dev.db' }, { db, log }))
      .rejects.toMatchObject({ code: expect.stringContaining('CONFIRM_TARGET_MISMATCH') })
    expect(log.mock.calls[0][0]).toContain('demo-provision.target')
  })
})

describe('demo provision printed summary', () => {
  it.each([
    ['would-create', 'DRY RUN: nothing was written'],
    ['created', 'APPLIED: created the following'],
    ['already-provisioned', 'ALREADY PROVISIONED: nothing was written'],
  ])('%s says what was and was not created and the next UI step', (status, headline) => {
    const text = describeProvisionOutcome({ mode: status === 'would-create' ? 'dry-run' : 'apply', status }).join('\n')
    expect(text).toContain(headline)
    expect(text).toContain('one empty starter Space')
    expect(text).toContain('NOT created')
    expect(text).toContain('projects, workstreams or work items')
    expect(text).toContain('open /projects')
    expect(text).not.toMatch(/@|password:/i)
  })
})
