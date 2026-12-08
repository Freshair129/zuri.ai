import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { evaluateSameOriginWrite } from './modules/identity/same-origin-write.js'
import { apiRateLimitedResponseBody, getApiRateLimiter } from './modules/identity/api-rate-limit.js'

// @req FR-252 — apply a uniform Origin check to every API write route.
// @req FR-224 — after the Origin check, apply the general per-viewer API budget (fails open).
// @spec ADR-097, ADR-058
// @tested tests/unit/identity/same-origin-write.test.js, tests/unit/identity/write-route-coverage.test.js,
//   tests/unit/identity/api-rate-limit.test.js

export async function middleware(request) {
  const result = evaluateSameOriginWrite({
    method: request.method,
    pathname: request.nextUrl.pathname,
    headers: request.headers,
    env: process.env,
  })
  if (result.allowed) {
    const limit = await getApiRateLimiter().check({
      method: request.method,
      pathname: request.nextUrl.pathname,
      headers: request.headers,
    })
    if (limit.allowed) return NextResponse.next()

    const limitedRequestId = randomUUID()
    return NextResponse.json(apiRateLimitedResponseBody(limit.retryAfterSeconds, limitedRequestId), {
      status: 429,
      headers: {
        'Cache-Control': 'no-store',
        'Retry-After': String(limit.retryAfterSeconds),
        'X-Request-ID': limitedRequestId,
      },
    })
  }

  const requestId = randomUUID()
  return NextResponse.json({
    code: 'CSRF_INVALID',
    message: 'CSRF validation failed.',
    requestId,
    retryable: false,
  }, {
    status: result.status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Request-ID': requestId,
    },
  })
}

export const config = {
  runtime: 'nodejs',
  matcher: ['/api/:path*'],
}
