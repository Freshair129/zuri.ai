// @req FR-142 — boot-time configuration check: a pure inspection of the process
//   environment that names misconfigured variables so an operator sees them in the
//   startup log and in the authenticated deep-health summary.
// @spec SEC-009 — output carries variable NAMES and fixed problem codes only; a value
//   (secret, URL, host, number) never appears in a problem, a log line or a summary.
// @spec SEC-006 — warn-only: this module never throws and never aborts startup, so a
//   demo with partial configuration keeps running.
// @tested tests/unit/config-validation.test.js

import { localFileBridgeEnabled, parseApprovedMountRoots } from '@/modules/project-manager/local-files/mount-policy'

const POSTGRES_URL_KEYS = ['POSTGRES_PRISMA_URL', 'POSTGRES_URL', 'POSTGRES_URL_NON_POOLING', 'DATABASE_POSTGRES_URL', 'DATABASE_URL']
const POSITIVE_INTEGER_KEYS = [
  'ZURI_API_RATE_LIMIT_READ_PER_MIN',
  'ZURI_API_RATE_LIMIT_WRITE_PER_MIN',
  'ZURI_API_RATE_LIMIT_EXPENSIVE_PER_MIN',
  'ZURI_API_RATE_LIMIT_ADDRESS_MULTIPLIER',
  'ZURI_TRUSTED_PROXY_HOPS',
]
// bearerMatches() rejects any deployment token shorter than this, so a shorter one
// silently turns its route into a permanent 401.
const BEARER_TOKEN_KEYS = ['ZURI_HEALTH_DEEP_TOKEN', 'ZURI_RETENTION_SWEEP_TOKEN', 'ZURI_LINE_WORKER_TOKEN']
const MIN_SECRET_LENGTH = 32
// @req FR-045 — the local file bridge needs an operator allowlist of mount roots;
// a bridge with none, or an allowlist entry that is not an absolute root, is named
// here. Enforcement fails closed on its own — this only makes the reason visible.
// @spec SEC-007
// @tested tests/unit/config-validation.test.js
const LOCAL_FILE_MOUNT_ROOTS_KEY = 'ZURI_LOCAL_FILE_MOUNT_ROOTS'

const isSet = value => typeof value === 'string' ? value.trim() !== '' : value !== undefined && value !== null

/**
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ ok: boolean, problems: Array<{code: string, variable: string}> }}
 */
export function validateRuntimeConfig(env = process.env) {
  const problems = []
  const add = (code, variable) => problems.push({ code, variable })
  const source = env && typeof env === 'object' ? env : {}
  const production = source.NODE_ENV === 'production' && source.NEXT_PHASE !== 'phase-production-build'

  if (production) {
    const hasPostgres = POSTGRES_URL_KEYS.some(key => /^(postgres|postgresql):/i.test(String(source[key] ?? '').trim()))
    if (!hasPostgres) add('PRODUCTION_DATABASE_URL_MISSING', 'POSTGRES_PRISMA_URL')
    const secret = source.ZURI_SESSION_SECRET
    if (!isSet(secret)) add('SESSION_SECRET_MISSING', 'ZURI_SESSION_SECRET')
    else if (String(secret).length < MIN_SECRET_LENGTH) add('SESSION_SECRET_TOO_SHORT', 'ZURI_SESSION_SECRET')
  }

  for (const key of POSITIVE_INTEGER_KEYS) {
    if (!isSet(source[key])) continue
    const text = String(source[key]).trim()
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < 1) add('NUMERIC_ENV_INVALID', key)
  }

  for (const key of BEARER_TOKEN_KEYS) {
    if (isSet(source[key]) && String(source[key]).length < MIN_SECRET_LENGTH) add('BEARER_TOKEN_TOO_SHORT', key)
  }

  const mountRoots = parseApprovedMountRoots(source)
  if (localFileBridgeEnabled(source) && mountRoots.approved.length === 0) add('LOCAL_FILE_MOUNT_ROOTS_MISSING', LOCAL_FILE_MOUNT_ROOTS_KEY)
  if (mountRoots.invalidCount > 0) add('LOCAL_FILE_MOUNT_ROOT_INVALID', LOCAL_FILE_MOUNT_ROOTS_KEY)

  return { ok: problems.length === 0, problems }
}

/** Log each problem once, as `code variable-name` lines. Never throws. */
export function logConfigProblems(result, warn = console.warn) {
  try {
    for (const { code, variable } of result.problems) warn(`[config] ${code}: ${variable}`)
  } catch { /* logging must never affect startup */ }
}
