import { NextResponse } from 'next/server'
import { resetPassword } from '@/modules/identity/auth-service'
import { consumePasswordResetRateLimits, isRateLimitError } from '@/modules/identity/rate-limit'
import { authUnavailableResponse, rateLimitResponse } from '@/app/api/_helpers'

// @req FR-104 — the public consume leg: a handed-over token sets a new
//   PersonCredential, burns itself, and revokes every active session. One
//   generic failure for unknown/used/expired tokens — this route must never
//   help enumerate which guesses landed. It is unauthenticated, so it is
//   metered per client address before any body parse or hashing, and the
//   service spends scrypt only on a live token.
// @spec SDD-054, SEC-008, SEC-014
// @tested tests/unit/password-reset-routes.test.js, tests/integration/password-reset-rate-limit.test.js

export const dynamic = 'force-dynamic'

export async function POST(request, options = {}) {
  try {
    await consumePasswordResetRateLimits({ headers: request.headers, db: options.db, now: options.now })
  } catch (error) {
    if (isRateLimitError(error)) return rateLimitResponse('PASSWORD_RESET_RATE_LIMITED', error.retryAfterSeconds)
    // Fail closed without saying why: limiter persistence trouble is not the caller's business.
    return authUnavailableResponse()
  }

  const body = await request.json().catch(() => ({}))
  const result = await resetPassword({ token: body?.token, newPassword: body?.newPassword, db: options.db })
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }
  return NextResponse.json({ success: true })
}
