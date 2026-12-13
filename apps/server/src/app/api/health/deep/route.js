import { NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { bearerMatches } from '@/modules/platform-control/application/programme-usage-reports'
import { validateRuntimeConfig } from '@/lib/config-validation'

// @req FR-142 — deep readiness probe beside the shallow liveness probe: `GET
//   /api/health/deep` reports coarse per-check states (database round trip, the
//   RateLimitBucket table, last retention-sweep evidence, configuration summary).
// @spec SEC-009 — states, booleans and variable NAMES only: no error text, host,
//   provider, value or count of customer data can leave through this route.
// @spec SEC-001 — NOT public: a deployment bearer (`ZURI_HEALTH_DEEP_TOKEN`, 32+
//   chars) compared in constant time before any query runs; unset token fails
//   closed with 401, like the other deployment-authenticated routes. The health routes
//   are exempt from the API rate limiter (FR-224), so a monitor is never throttled.
// @tested tests/unit/health-deep-route.test.js

export const dynamic = 'force-dynamic'

const NO_STORE = { 'cache-control': 'no-store' }
const RETENTION_FRESH_MS = 48 * 60 * 60 * 1000

async function attempt(fn) {
  try { await fn(); return 'ok' } catch { return 'unreachable' }
}

export function createDeepHealthGet({ db = prisma, env = process.env, clock = () => Date.now() } = {}) {
  return async function deepHealthGet(request) {
    if (!bearerMatches(request.headers.get('authorization'), env.ZURI_HEALTH_DEEP_TOKEN)) {
      return NextResponse.json({ error: 'HEALTH_DEEP_CREDENTIAL_REQUIRED' }, { status: 401, headers: NO_STORE })
    }
    const startedAt = clock()
    const database = await attempt(() => db.$queryRaw`SELECT 1`)
    const rateLimitTable = database === 'ok' ? await attempt(() => db.rateLimitBucket.findFirst({ select: { key: true } })) : 'skipped'

    let retention = 'unknown'
    if (database === 'ok') {
      try {
        const last = await db.auditEvent.findFirst({
          where: { entityType: 'RETENTION_SWEEP', action: 'RETENTION_SWEEP_COMPLETED' },
          orderBy: { occurredAt: 'desc' },
          select: { occurredAt: true },
        })
        retention = !last ? 'none' : (clock() - new Date(last.occurredAt).getTime() <= RETENTION_FRESH_MS ? 'recent' : 'stale')
      } catch { retention = 'unknown' }
    }

    const config = validateRuntimeConfig(env)
    const critical = database === 'ok' && rateLimitTable === 'ok'
    const status = !critical ? 'degraded' : (config.ok ? 'ok' : 'warn')
    return NextResponse.json(
      {
        status,
        checks: { database, rateLimitTable, retentionSweep: retention },
        config: { ok: config.ok, problemCount: config.problems.length, problems: config.problems },
        latencyMs: clock() - startedAt,
        checkedAt: new Date(clock()).toISOString(),
      },
      { status: critical ? 200 : 503, headers: NO_STORE },
    )
  }
}

export const GET = createDeepHealthGet()
