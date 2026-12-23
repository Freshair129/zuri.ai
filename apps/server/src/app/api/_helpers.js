import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { computeErrorFingerprint, logger, parseStackFrames } from '@/lib/observability/logger'

// @req FR-077, FR-149, FR-151 — the shared route error mapper: a database failure
//   is reported as a server error, not as the caller's invalid input.
// @spec SDD-008 — the Zod boundary no compiler enforces, so its contract is a test.
// @tested tests/unit/api-error-mapping.test.js
//
// Root cause and evidence: .brain/rca/2026-09-11-fr077-inventory-expired-transaction.md

export function ok(data, init) {
  return NextResponse.json(data, init)
}

// @req FR-224, FR-296, FR-297 — authentication rate refusals share the retry body/header contract.
// @spec SEC-026
// @tested tests/integration/auth-rate-limit.test.js
export function rateLimitResponse(error, retryAfterSeconds) {
  const retry = Number.isInteger(retryAfterSeconds) && retryAfterSeconds > 0
    ? retryAfterSeconds
    : 1
  return NextResponse.json(
    { success: false, error, retryAfterSeconds: retry },
    { status: 429, headers: { 'Retry-After': String(retry) } },
  )
}

// @req FR-296, FR-297 — limiter persistence failures fail closed without revealing account state.
// @spec SEC-026
// @tested tests/unit/fr046-auth-route.test.js, tests/integration/auth-rate-limit.test.js
export function authUnavailableResponse() {
  return NextResponse.json({ success: false, error: 'AUTH_UNAVAILABLE' }, { status: 503 })
}

/**
 * Throw from a route handler to choose the status explicitly instead of
 * relying on message sniffing (used by the enterprise API, where integrators
 * branch on the status code).
 */
export function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

/**
 * Prisma's own error classes, by name.
 *
 * Matched on `name` rather than with `instanceof` on purpose. This app builds two
 * Prisma clients — `@prisma/client` for the SQLite dev/test database and
 * `@zuri/prisma-postgres` for production (`src/lib/db.js`) — and their error classes
 * are distinct constructors: an `instanceof` check against either one is false for
 * every error thrown by the other. A fix written that way would work in test and be
 * absent in production, which is the environment this mapping matters most in.
 */
const PRISMA_ERROR_NAMES = new Set([
  'PrismaClientKnownRequestError',
  'PrismaClientUnknownRequestError',
  'PrismaClientValidationError',
  'PrismaClientInitializationError',
  'PrismaClientRustPanicError',
])

/**
 * The status a Prisma failure deserves, or `null` when the error is not Prisma's.
 *
 * A database failure is never a statement about the caller's input, but Prisma's
 * messages are full of the words the refusal sniff below reads as one: an expired
 * interactive transaction says "cannot be executed", a malformed query says
 * "Unknown argument". Both used to reach the browser as HTTP 400 with no field to
 * blame — the FR-077 e2e flake, and the FR-149/FR-151 provisioning traces whose call
 * sites raised their transaction timeouts to work around the symptom. Classifying by
 * type before sniffing text keeps an infrastructure failure legible as one.
 */
function prismaErrorStatus(err) {
  if (!PRISMA_ERROR_NAMES.has(err?.name)) return null
  // P2025 is the one Prisma code that genuinely describes the request rather than the
  // database: the row the caller named does not exist. It already answered 404 through
  // the "not found" branch below, and keeps doing so.
  return err?.code === 'P2025' ? 404 : 500
}

/**
 * The body every unclassified server failure answers with. The real error text can
 * carry Prisma/SQL fragments, file paths or customer data, so it is logged
 * server-side (allowlisted fields only) and the caller gets a request id to quote.
 */
export const INTERNAL_ERROR_MESSAGE = 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง (Internal server error)'

export function internalErrorResponse(err) {
  const requestId = randomUUID()
  // TEMPORARY DIAGNOSTIC (remove before merge).
  if (process.env.ZURI_E2E_SERVER_DIAGNOSTICS === '1') console.error(`[diag] 500 ${new Date().toISOString()} ${err?.name} ${err?.code || ''} ${String(err?.stack).replace(/\s+/g, ' ').slice(0, 900)}`)
  try {
    // The fingerprint (name + message + first call site) lets an operator group
    // recurrences without the message itself ever reaching a log line.
    const fingerprint = computeErrorFingerprint({
      name: err?.name,
      message: err?.message,
      frames: parseStackFrames(err?.stack),
    })
    logger.error('api.unhandled_error', {
      requestId,
      stage: 'api.handle',
      errorCode: [err?.name, err?.code].filter((v) => typeof v === 'string' && v).join(':') || 'Error',
      eventId: fingerprint.slice(0, 16),
    })
  } catch {
    // Logging must never turn a 500 into a different failure.
  }
  return NextResponse.json(
    { error: INTERNAL_ERROR_MESSAGE, code: 'INTERNAL_ERROR', requestId },
    { status: 500, headers: { 'Cache-Control': 'no-store', 'X-Request-ID': requestId } },
  )
}

export async function handle(fn) {
  try {
    const data = await fn()
    if (data instanceof Response) return data
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', issues: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`) },
        { status: 400 }
      )
    }
    const message = err?.message || 'Unknown error'
    const notFound = /not found/i.test(message)
    const denied = /denied|not allowed|cycle|must|cannot|requires|unknown/i.test(message)
    // A status the service chose still wins — a P2002 race that a caller deliberately
    // reports as a retryable 409 is that caller's decision, not a lost server error.
    const status = Number(err?.status) || prismaErrorStatus(err) || (notFound ? 404 : denied ? 400 : 500)
    // A refusal may carry a structured list the caller needs to act on (FR-156:
    // which components a recipe build is short of). Passed through only when
    // the service set it deliberately as an array; never the raw error object.
    // A bare 500 is by definition a failure nobody classified: its message is
    // internal text, never copy meant for the caller. A status the service chose
    // (including a deliberate 5xx code such as a 503) keeps its own message.
    if (status === 500 && !Number(err?.status)) return internalErrorResponse(err)
    const details = Array.isArray(err?.details) ? err.details : undefined
    // @req FR-224 — a rate-limited refusal says when to retry, in the body and in
    // the standard header. Passed through only as a positive integer.
    const retryAfterSeconds = status === 429 && Number.isInteger(err?.retryAfterSeconds) && err.retryAfterSeconds > 0
      ? err.retryAfterSeconds
      : undefined
    const body = { error: message, ...(details ? { details } : {}), ...(retryAfterSeconds ? { retryAfterSeconds } : {}) }
    return NextResponse.json(body, { status, ...(retryAfterSeconds ? { headers: { 'Retry-After': String(retryAfterSeconds) } } : {}) })
  }
}

export function queryParams(request) {
  const url = new URL(request.url)
  return Object.fromEntries(url.searchParams.entries())
}

// @req FR-084 — retain actual UTF-8 body size before JSON parsing discards whitespace/duplicate keys.
// @tested tests/integration/pipeline-request-bounds.test.js
export async function readPipelineBody(request) {
  const bytes=Buffer.from(await request.arrayBuffer())
  let body
  try { body=JSON.parse(bytes.toString('utf8')) } catch { throw httpError(400,'INVALID_ENVELOPE') }
  return {body,requestBodyBytes:bytes.byteLength}
}
