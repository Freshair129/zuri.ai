// @req FR-224 — general API budget built on the same durable fixed-window
//   RateLimitBucket primitive as the credential and login limits: one bucket per
//   viewer (session cookie / bearer, hashed) and route class, answering 429 with
//   Retry-After and a Thai message.
// @spec ADR-058 (a table, not Redis); SEC-006 — bounded, PII-minimized keys; this is
//   an abuse backstop, never an authorization control, and it fails OPEN.
// @tested tests/unit/identity/api-rate-limit.test.js

import { createHash, randomUUID } from 'node:crypto'

// This module is imported by middleware for EVERY /api request, including
// /api/health. It must therefore never import the database client (or anything that
// does) at load time: `@/lib/db` throws PRODUCTION_DATABASE_URL_REQUIRED when the
// database is unconfigured, which would take the whole API down. The heavy modules
// are loaded lazily inside `check`, whose try/catch fails open.
const loadRateLimit = () => import('@/modules/identity/rate-limit')
const loadDb = async () => (await import('@/lib/db')).default

export const API_RATE_LIMIT_WINDOW_SECONDS = 60
export const API_RATE_LIMIT_CLASSES = Object.freeze(['read', 'write', 'expensive'])

/**
 * Per-viewer requests per window. Deliberately far above what the web UI, the e2e
 * suite or a demo session produces (a page load is a few dozen reads); the point is
 * to stop a runaway script or loop, not to shape normal use.
 */
export const API_RATE_LIMIT_DEFAULTS = Object.freeze({
  read: 600,
  write: 240,
  expensive: 60,
  /** Per-address backstop = class limit x this (many viewers may share one NAT). */
  addressMultiplier: 5,
})

const BUCKET_PREFIX = 'API_RATE_LIMIT:'
const CLEANUP_INTERVAL_MS = 60 * 1000
const CLEANUP_RETAIN_MS = 10 * 60 * 1000
const LOCAL_ADDRESS_MAX_ENTRIES = 5000
const SESSION_COOKIE = 'zuri_session'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Routes that authenticate with a deployment bearer or a provider signature and are
 * driven by workers, schedulers or providers. Throttling them would only delay
 * retention sweeps, LINE deliveries and job claims, so they are never counted.
 * Auth routes keep their own stricter durable limits (FR-094/095/120/224).
 */
export const API_RATE_LIMIT_EXEMPT_PREFIXES = Object.freeze([
  '/health',
  '/auth/',
  '/internal/',
  '/line-oa/worker',
  '/line-oa/rich-menu-worker',
  '/integrations/notion/webhook',
  '/agent/memory-retention',
  '/agent/trace-retention-sweep',
  '/crm/archive-expiry',
  '/crm/retention-sweep',
  '/integration/raw-retention-sweep',
  '/platform/programme-usage-reports',
  '/platform/task-usage-ledger',
  '/platform/usage-events/rollup',
  '/growth/external-marketing-reports',
])

const EXEMPT_PATTERNS = Object.freeze([
  /^\/line-oa\/accounts\/[^/]+\/webhook$/,
])

/** Every method is expensive under these prefixes (bulk export/import of a tenant). */
const EXPENSIVE_ALL_METHODS = Object.freeze(['/backup/', '/tenant/export'])
/** Only state-changing methods are expensive here; plain reads stay in the read class. */
const EXPENSIVE_WRITE_PREFIXES = Object.freeze([
  '/knowledge/',
  '/ingest/',
  '/import/',
  '/agent/',
  '/mcp',
  '/control/knowledge-studio',
])
const EXPENSIVE_WRITE_EXCLUDED = Object.freeze(['/agent/approval-notifications'])

const matchesPrefix = (pathname, prefix) => (
  prefix.endsWith('/')
    ? pathname.startsWith(prefix) || pathname === prefix.slice(0, -1)
    : pathname === prefix || pathname.startsWith(`${prefix}/`)
)

/** @returns {'exempt'|'read'|'write'|'expensive'} */
export function classifyApiRoute(method, pathname) {
  // Prefix tables are relative to the API root so the path-reachability
  // test (tests/unit/api-path-reachability.test.js) does not mistake them for fetch targets.
  const API_ROOT = '/api'
  if (typeof pathname !== 'string' || !(pathname === API_ROOT || pathname.startsWith(`${API_ROOT}/`))) return 'exempt'
  const path = pathname.slice(API_ROOT.length).replace(/\/+$/, '') || '/'
  if (API_RATE_LIMIT_EXEMPT_PREFIXES.some(prefix => matchesPrefix(path, prefix))) return 'exempt'
  if (EXEMPT_PATTERNS.some(pattern => pattern.test(path))) return 'exempt'

  const isRead = READ_METHODS.has(typeof method === 'string' ? method.toUpperCase() : 'GET')
  if (EXPENSIVE_ALL_METHODS.some(prefix => matchesPrefix(path, prefix))) return 'expensive'
  if (!isRead
    && EXPENSIVE_WRITE_PREFIXES.some(prefix => matchesPrefix(path, prefix))
    && !EXPENSIVE_WRITE_EXCLUDED.some(prefix => matchesPrefix(path, prefix))) return 'expensive'
  return isRead ? 'read' : 'write'
}

function positiveInteger(raw, fallback) {
  if (raw === undefined || raw === null) return fallback
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) return fallback
  const value = Number(text)
  return Number.isSafeInteger(value) && value >= 1 ? value : fallback
}

/** `ZURI_API_RATE_LIMIT=off|0|false|disabled` is the operator's kill switch. */
export function apiRateLimitEnabled(env = process.env) {
  const raw = env?.ZURI_API_RATE_LIMIT
  if (raw === undefined || raw === null) return true
  return !/^(?:off|0|false|no|disabled)$/i.test(String(raw).trim())
}

export function resolveApiRateLimits(env = process.env) {
  return {
    read: positiveInteger(env?.ZURI_API_RATE_LIMIT_READ_PER_MIN, API_RATE_LIMIT_DEFAULTS.read),
    write: positiveInteger(env?.ZURI_API_RATE_LIMIT_WRITE_PER_MIN, API_RATE_LIMIT_DEFAULTS.write),
    expensive: positiveInteger(env?.ZURI_API_RATE_LIMIT_EXPENSIVE_PER_MIN, API_RATE_LIMIT_DEFAULTS.expensive),
    addressMultiplier: positiveInteger(env?.ZURI_API_RATE_LIMIT_ADDRESS_MULTIPLIER, API_RATE_LIMIT_DEFAULTS.addressMultiplier),
  }
}

const hash = value => createHash('sha256').update(value, 'utf8').digest('hex')

function sessionCookieValue(headers) {
  const cookie = headers?.get?.('cookie')
  if (typeof cookie !== 'string' || !cookie) return null
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === SESSION_COOKIE) {
      const value = part.slice(index + 1).trim()
      return value || null
    }
  }
  return null
}

/** Viewer identity for bucketing: opaque credential, hashed. Never resolved against the DB. */
export function apiRateLimitViewerKey(headers, pathname) {
  // FR-318: the public surface authenticates by bearer only. Counting its cookie
  // would give a caller a fresh budget for every value it makes up.
  const publicSurface = pathname?.startsWith('/api' + '/v1/')
  const session = publicSurface ? null : sessionCookieValue(headers)
  if (session) return `S:${hash(session)}`
  const authorization = headers?.get?.('authorization')
  if (typeof authorization === 'string' && authorization.trim()) return `B:${hash(authorization.trim())}`
  return null
}

function safeAddress(passwordLoginClientAddress, headers, env) {
  try {
    return passwordLoginClientAddress(headers, env)
  } catch {
    return null // invalid proxy configuration must never take the API down
  }
}

export function apiRateLimitedResponseBody(retryAfterSeconds, requestId = randomUUID()) {
  return {
    code: 'API_RATE_LIMITED',
    message: 'มีการเรียกใช้งานถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
    requestId,
    retryable: true,
    retryAfterSeconds,
  }
}

/**
 * @param {object} [options]
 * @param {object} [options.db] Prisma client or compatible rateLimitBucket store
 * @param {() => (number|Date)} [options.now] injectable clock
 * @param {object} [options.env]
 * @param {(message: string) => void} [options.warn]
 */
export function createApiRateLimiter({ db: injectedDb, now = Date.now, env = process.env, warn = console.warn } = {}) {
  let lastCleanupAt = Number.NEGATIVE_INFINITY
  let cleanupInProgress = null
  let lastWarnAt = Number.NEGATIVE_INFINITY
  // Per-address ceiling for requests that carry a credential, held in this process
  // only: it exists to stop one address from minting endless fresh credentials, and a
  // DB round trip per request for it would cost more than the abuse it prevents.
  const localAddress = new Map()

  const warnOnce = (error) => {
    const at = Number(now())
    if (at - lastWarnAt < 60_000) return
    lastWarnAt = at
    try { warn(`[api-rate-limit] failing open: ${error?.code || error?.name || 'ERROR'}`) } catch { /* ignore */ }
  }

  function cleanup(db, at) {
    if (cleanupInProgress || at - lastCleanupAt < CLEANUP_INTERVAL_MS) return
    lastCleanupAt = at
    cleanupInProgress = Promise.resolve()
      .then(() => db.rateLimitBucket.deleteMany({
        where: { key: { startsWith: BUCKET_PREFIX }, windowStart: { lte: new Date(at - CLEANUP_RETAIN_MS) } },
      }))
      .catch(() => {})
      .finally(() => { cleanupInProgress = null })
  }

  function consumeLocalAddress(key, limit, at, windowMs) {
    let entry = localAddress.get(key)
    if (!entry || at - entry.start >= windowMs) {
      if (localAddress.size >= LOCAL_ADDRESS_MAX_ENTRIES) {
        for (const [candidate, value] of localAddress) {
          if (at - value.start >= windowMs) localAddress.delete(candidate)
        }
        if (localAddress.size >= LOCAL_ADDRESS_MAX_ENTRIES) return { allowed: true } // bounded: shed state, not requests
      }
      entry = { start: at, count: 0 }
      localAddress.set(key, entry)
    }
    entry.count += 1
    if (entry.count > limit) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.start + windowMs - at) / 1000)) }
    }
    return { allowed: true }
  }

  return {
    /**
     * @returns {Promise<{allowed: true}|{allowed: false, retryAfterSeconds: number, routeClass: string}>}
     */
    async check({ method, pathname, headers }) {
      try {
        if (!apiRateLimitEnabled(env)) return { allowed: true }
        const routeClass = classifyApiRoute(method, pathname)
        if (routeClass === 'exempt') return { allowed: true }

        const limits = resolveApiRateLimits(env)
        const limit = limits[routeClass]
        const viewer = apiRateLimitViewerKey(headers, pathname)
        const { consumeRateLimit, isRateLimitError, passwordLoginClientAddress } = await loadRateLimit()
        const address = safeAddress(passwordLoginClientAddress, headers, env)
        // No credential and no trusted address: nothing to attribute the request to,
        // and grouping anonymous callers in one bucket would let one throttle all.
        if (!viewer && !address) return { allowed: true }

        const db = injectedDb ?? await loadDb()
        const at = new Date(now())
        const windowMs = API_RATE_LIMIT_WINDOW_SECONDS * 1000
        cleanup(db, at.getTime())

        if (viewer && address) {
          const local = consumeLocalAddress(`${routeClass}:${hash(address)}`, limit * limits.addressMultiplier, at.getTime(), windowMs)
          if (!local.allowed) return { allowed: false, retryAfterSeconds: local.retryAfterSeconds, routeClass }
        }

        const key = viewer
          ? `${BUCKET_PREFIX}${routeClass.toUpperCase()}:${viewer}`
          : `${BUCKET_PREFIX}${routeClass.toUpperCase()}:A:${hash(address)}`
        try {
          await consumeRateLimit({
            key,
            limit,
            windowSeconds: API_RATE_LIMIT_WINDOW_SECONDS,
            db,
            now: () => at,
          })
        } catch (error) {
          if (!isRateLimitError(error)) throw error
          // The primitive also answers "limited" after five lost compare-and-sets, which
          // a page firing parallel requests can produce without ever reaching the limit.
          // Only a bucket that is actually full counts; contention fails open.
          const row = await db.rateLimitBucket.findUnique({ where: { key } })
          const resetAtMs = row ? row.windowStart.getTime() + windowMs : 0
          if (!row || row.count < limit || resetAtMs <= at.getTime()) return { allowed: true }
          return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - at.getTime()) / 1000)),
            routeClass,
          }
        }
        return { allowed: true }
      } catch (error) {
        warnOnce(error)
        return { allowed: true }
      }
    },
  }
}

let shared
/** Process-wide limiter used by middleware; created lazily so importing never touches the DB. */
export function getApiRateLimiter() {
  shared ||= createApiRateLimiter()
  return shared
}
