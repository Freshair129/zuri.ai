// @req FR-318 — the one request path of the public surface: off unless switched on,
// a service credential resolved for the scope the operation names (FR-317), strict
// query validation, and one error envelope with stable codes.
// @spec ADR-133, SEC-001, SEC-006
// @tested tests/integration/fr318-public-api.test.js

import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { logger } from '@/lib/observability/logger'
import { resolveServiceCredential } from '@/modules/identity/api-access-auth'
import { PUBLIC_API_ERRORS } from './contract.js'

// The operator's switch. Anything but the exact word leaves the surface closed.
export function publicApiEnabled(env = process.env) {
  return env.ZURI_PUBLIC_API_ENABLED === 'true'
}

export function publicApiError(code) {
  return Object.assign(new Error(code), { publicCode: code })
}

function respond(body, { status = 200, requestId, headers = {} }) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Request-ID': requestId, ...headers },
  })
}

export function publicApiRefusal(code, requestId = randomUUID()) {
  const { status, message } = PUBLIC_API_ERRORS[code]
  return respond(
    { code, message, requestId, retryable: status >= 500 },
    { status, requestId, headers: status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {} },
  )
}

function codeFor(error) {
  if (error?.publicCode) return error.publicCode
  if (error instanceof ZodError) return 'VALIDATION_FAILED'
  if (error?.message === 'API_ACCESS_KEY_SCOPE_DENIED') return 'SCOPE_DENIED'
  return 'INTERNAL_ERROR'
}

/** A read handler for one operation of the contract. The handler returns the response body. */
export function publicRead(operation, handler) {
  return async (request) => {
    const requestId = randomUUID()
    try {
      if (!publicApiEnabled()) return publicApiRefusal('NOT_FOUND', requestId)
      const viewer = await resolveServiceCredential(request, { scope: operation.scope })
      if (!viewer) return publicApiRefusal('UNAUTHENTICATED', requestId)
      const query = operation.query.parse(Object.fromEntries(new URL(request.url).searchParams))
      return respond(await handler({ viewer, query }), { requestId })
    } catch (error) {
      const code = codeFor(error)
      if (code === 'INTERNAL_ERROR') {
        logger.error('api.unhandled_error', {
          requestId,
          stage: 'api.public',
          errorCode: [error?.name, error?.code].filter((value) => typeof value === 'string' && value).join(':') || 'Error',
        })
      }
      return publicApiRefusal(code, requestId)
    }
  }
}
