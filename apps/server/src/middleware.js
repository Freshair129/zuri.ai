import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { evaluateSameOriginWrite } from './modules/identity/same-origin-write.js'
import { evaluateRequestBodyLimit, requestBodyLimitResponseBody } from './modules/identity/request-body-limit.js'
import { apiRateLimitedResponseBody, getApiRateLimiter } from './modules/identity/api-rate-limit.js'

// @req FR-252 — apply a uniform Origin check to every API write route, then a uniform
//   request-body ceiling judged from Content-Length (the body is never read here).
// @req FR-224 — after both checks, apply the general per-viewer API budget (fails open).
// @spec ADR-097, ADR-058
// @tested tests/unit/identity/same-origin-write.test.js, tests/unit/identity/write-route-coverage.test.js,
//   tests/unit/identity/api-rate-limit.test.js, tests/unit/identity/request-body-limit-middleware.test.js

export async function middleware(request) {
  const result = evaluateSameOriginWrite({
    method: request.method,
    pathname: request.nextUrl.pathname,
    headers: request.headers,
    env: process.env,
  })
  if (!result.allowed) {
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

  // Order matters. The Origin check runs first so a foreign-origin write gets the same
  // CSRF_INVALID whatever its size (no size oracle for cross-site callers). The body
  // ceiling runs before the rate limiter: it is a pure header check, so a refused write
  // costs no limiter database round trip and spends none of the viewer's API budget.
  const bodyLimit = evaluateRequestBodyLimit({
    method: request.method,
    pathname: request.nextUrl.pathname,
    headers: request.headers,
    env: process.env,
  })
  if (!bodyLimit.allowed) {
    const requestId = randomUUID()
    return NextResponse.json(requestBodyLimitResponseBody(bodyLimit, requestId), {
      status: bodyLimit.status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-ID': requestId,
      },
    })
  }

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

export const config = {
  runtime: 'nodejs',
  matcher: ['/api/:path*'],
}
