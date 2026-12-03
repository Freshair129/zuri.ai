// @req FR-120 — the shared per-address signup budget is a compensating control
//   for the enumeration a distinguishable "email taken" answer permits.
// @spec SEC-008, ADR-058
// @tested tests/unit/fr120-signup-rate-limit.test.js

import { createHash } from 'node:crypto'
import prisma from '@/lib/db'
import {
  consumeRateLimit,
  isRateLimitError,
  passwordLoginClientAddress,
} from '@/modules/identity/rate-limit'

/**
 * A fixed-window counter stored in the shared RateLimitBucket table, so every
 * server instance consumes the same address budget.
 *
 * The address still depends on correct proxy trust: configure
 * ZURI_TRUSTED_PROXY_HOPS to match the proxies that append to
 * x-forwarded-for. When the configured chain is missing, short, or invalid,
 * callers share one installation-wide `unknown` bucket. This generous limit
 * is a speed bump against a naive scanner, not a defence against a deliberate
 * attacker who can rotate addresses rapidly through one window. Signup checks
 * opportunistically remove expired rows at most once per minute per process;
 * idle periods can retain expired rows until the next check. Database and
 * invalid proxy configuration errors are rethrown so signup fails closed.
 */
export const SIGNUP_RATE_LIMIT_MAX = 20
export const SIGNUP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000

const SIGNUP_BUCKET_PREFIX = 'AUTH_RATE_LIMIT:SIGNUP:ADDRESS:'
const SIGNUP_BUCKET_CLEANUP_INTERVAL_MS = 60 * 1000

const hashAddress = address => createHash('sha256').update(address, 'utf8').digest('hex')

/** Return the stable, PII-minimized shared bucket key for a signup request. */
export function signupSourceKey(headers, env = process.env) {
  const address = passwordLoginClientAddress(headers, env) || 'unknown'
  return `${SIGNUP_BUCKET_PREFIX}${hashAddress(address)}`
}

/**
 * @param {object} [options]
 * @param {number} [options.max] attempts permitted per address per window
 * @param {number} [options.windowSeconds] window length in seconds
 * @param {number} [options.windowMs] window length in milliseconds
 * @param {object} [options.db] Prisma client or compatible rateLimitBucket store
 * @param {() => (number|Date)} [options.now] clock, injectable so tests need not sleep
 * @param {object} [options.env] environment containing ZURI_TRUSTED_PROXY_HOPS
 */
export function createSignupRateLimiter({
  max = SIGNUP_RATE_LIMIT_MAX,
  windowSeconds,
  windowMs = SIGNUP_RATE_LIMIT_WINDOW_MS,
  db = prisma,
  now = Date.now,
  env = process.env,
} = {}) {
  const durationSeconds = windowSeconds ?? Math.ceil(windowMs / 1000)
  let lastCleanupAt = Number.NEGATIVE_INFINITY
  let cleanupInProgress

  async function cleanExpiredBuckets(at) {
    if (at.getTime() - lastCleanupAt < SIGNUP_BUCKET_CLEANUP_INTERVAL_MS) return
    if (cleanupInProgress) {
      await cleanupInProgress
      return
    }

    cleanupInProgress = db.rateLimitBucket.deleteMany({
      where: {
        key: { startsWith: SIGNUP_BUCKET_PREFIX },
        windowStart: { lte: new Date(at.getTime() - durationSeconds * 1000) },
      },
    })
    try {
      await cleanupInProgress
      lastCleanupAt = at.getTime()
    } finally {
      cleanupInProgress = undefined
    }
  }

  return {
    /**
     * Consume one attempt from the durable address bucket.
     *
     * @returns {Promise<{allowed: boolean, remaining: number, retryAfterSeconds: number}>}
     */
    async check(headers) {
      const key = signupSourceKey(headers, env)
      const at = new Date(now())
      await cleanExpiredBuckets(at)

      try {
        const result = await consumeRateLimit({
          key,
          limit: max,
          windowSeconds: durationSeconds,
          db,
          now: () => at,
        })
        return {
          allowed: true,
          remaining: result.remaining,
          retryAfterSeconds: Math.max(1, Math.ceil((result.resetAt.getTime() - at.getTime()) / 1000)),
        }
      } catch (error) {
        if (!isRateLimitError(error)) throw error

        // Keep rejected attempts counted while preserving the original fixed
        // window. The shared primitive refuses without writing unless forced.
        try {
          await consumeRateLimit({
            key,
            limit: max,
            windowSeconds: durationSeconds,
            force: true,
            db,
            now: () => at,
          })
        } catch (countingError) {
          if (!isRateLimitError(countingError)) throw countingError
        }

        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: error.retryAfterSeconds,
        }
      }
    },
  }
}

/** Module-level instance: all requests in this process use the shared DB bucket. */
export const signupRateLimiter = createSignupRateLimiter()
