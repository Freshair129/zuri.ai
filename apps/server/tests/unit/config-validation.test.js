// @req FR-142 — boot config validation names bad variables, never values.
// @spec SEC-009
// @tested tests/unit/config-validation.test.js
import { describe, expect, it, vi } from 'vitest'
import { validateRuntimeConfig, logConfigProblems } from '@/lib/config-validation'

describe('validateRuntimeConfig', () => {
  it('accepts an empty development environment', () => {
    expect(validateRuntimeConfig({})).toEqual({ ok: true, problems: [] })
  })

  it('flags a production environment without database url or session secret', () => {
    const { problems } = validateRuntimeConfig({ NODE_ENV: 'production' })
    expect(problems).toEqual([
      { code: 'PRODUCTION_DATABASE_URL_MISSING', variable: 'POSTGRES_PRISMA_URL' },
      { code: 'SESSION_SECRET_MISSING', variable: 'ZURI_SESSION_SECRET' },
    ])
  })

  it('accepts a configured production environment and ignores the Next build phase', () => {
    expect(validateRuntimeConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@h/db', ZURI_SESSION_SECRET: 's'.repeat(32) }).ok).toBe(true)
    expect(validateRuntimeConfig({ NODE_ENV: 'production', NEXT_PHASE: 'phase-production-build' }).ok).toBe(true)
  })

  it('flags a short session secret and short bearer tokens', () => {
    const { problems } = validateRuntimeConfig({
      NODE_ENV: 'production', POSTGRES_URL: 'postgres://x', ZURI_SESSION_SECRET: 'short', ZURI_HEALTH_DEEP_TOKEN: 'abc',
    })
    expect(problems.map(p => p.code)).toEqual(['SESSION_SECRET_TOO_SHORT', 'BEARER_TOKEN_TOO_SHORT'])
  })

  it('flags malformed numeric variables', () => {
    const { problems } = validateRuntimeConfig({
      ZURI_API_RATE_LIMIT_READ_PER_MIN: 'abc', ZURI_API_RATE_LIMIT_WRITE_PER_MIN: '0',
      ZURI_TRUSTED_PROXY_HOPS: '1.5', ZURI_API_RATE_LIMIT_EXPENSIVE_PER_MIN: '60',
    })
    expect(problems.map(p => p.variable)).toEqual([
      'ZURI_API_RATE_LIMIT_READ_PER_MIN', 'ZURI_API_RATE_LIMIT_WRITE_PER_MIN', 'ZURI_TRUSTED_PROXY_HOPS',
    ])
  })

  // @req FR-045 — the local file bridge is useless, and silently so, without an
  // operator allowlist of mount roots; boot names the variable.
  // @spec SEC-007
  it('names the mount-root allowlist when the local file bridge has none or a malformed entry', () => {
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_BRIDGE: '1' }).problems)
      .toEqual([{ code: 'LOCAL_FILE_MOUNT_ROOTS_MISSING', variable: 'ZURI_LOCAL_FILE_MOUNT_ROOTS' }])
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_BRIDGE: '1', ZURI_LOCAL_FILE_MOUNT_ROOTS: ' ; ' }).problems.map(p => p.code))
      .toEqual(['LOCAL_FILE_MOUNT_ROOTS_MISSING'])
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_BRIDGE: '1', ZURI_LOCAL_FILE_MOUNT_ROOTS: 'relative/dir;D:\\zuri-files' }).problems)
      .toEqual([{ code: 'LOCAL_FILE_MOUNT_ROOT_INVALID', variable: 'ZURI_LOCAL_FILE_MOUNT_ROOTS' }])
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_BRIDGE: '1', ZURI_LOCAL_FILE_MOUNT_ROOTS: 'relative/dir' }).problems.map(p => p.code))
      .toEqual(['LOCAL_FILE_MOUNT_ROOTS_MISSING', 'LOCAL_FILE_MOUNT_ROOT_INVALID'])
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_BRIDGE: '1', ZURI_LOCAL_FILE_MOUNT_ROOTS: 'D:\\zuri-files;/srv/zuri-files' }).ok).toBe(true)
    // The bridge off needs no allowlist; a stray allowlist is still checked for shape.
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_MOUNT_ROOTS: '/srv/zuri-files' }).ok).toBe(true)
    expect(validateRuntimeConfig({ ZURI_LOCAL_FILE_MOUNT_ROOTS: 'secret-relative-dir' }).problems.map(p => p.code)).toEqual(['LOCAL_FILE_MOUNT_ROOT_INVALID'])
  })

  it('never includes a value in its output or log lines', () => {
    const env = { ZURI_TRUSTED_PROXY_HOPS: 'sekret-value-123', NODE_ENV: 'production', ZURI_SESSION_SECRET: 'tiny-secret-xyz',
      ZURI_LOCAL_FILE_BRIDGE: '1', ZURI_LOCAL_FILE_MOUNT_ROOTS: 'private-relative-root' }
    const result = validateRuntimeConfig(env)
    const warn = vi.fn()
    logConfigProblems(result, warn)
    const text = JSON.stringify(result) + warn.mock.calls.flat().join('\n')
    expect(text).not.toContain('sekret-value-123')
    expect(text).not.toContain('tiny-secret-xyz')
    expect(text).not.toContain('private-relative-root')
    expect(warn).toHaveBeenCalledWith('[config] NUMERIC_ENV_INVALID: ZURI_TRUSTED_PROXY_HOPS')
  })
})
