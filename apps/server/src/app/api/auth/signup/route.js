import { NextResponse } from 'next/server'
import {
  AUTH_SESSION_COOKIE,
  authenticateUser,
} from '@/modules/identity/auth-service'
import { createAccount } from '@/modules/identity/signup-service'
import { assertSignupAllowed } from '@/modules/identity/signup-gate'
import { signupRateLimiter } from '@/modules/identity/signup-rate-limit'
import { ONBOARDING_STEP_PATHS } from '@/modules/identity/onboarding-steps'

// @req FR-120 — the public door: an unauthenticated visitor creates their own
//   Person and PersonCredential, and continues into FR-066 at its PROFILE step.
// @spec BR-002, SEC-008 — signup confers no authority: no PlatformGrant, no
//   Tenant/Business/Space/Project, no WorkspaceMembership.
// @tested tests/unit/fr120-signup-route.test.js, tests/unit/fr120-signup-gate.test.js, tests/e2e/fr120-signup.spec.js

async function readBody(request) {
  const contentType = request.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      return await request.json()
    } catch {
      return {}
    }
  }

  try {
    const form = await request.formData()
    return {
      email: form.get('email'),
      displayName: form.get('displayName'),
      password: form.get('password'),
      inviteToken: form.get('inviteToken'),
    }
  } catch {
    return {}
  }
}

export async function POST(request) {
  // Counted before anything is read or written, so a refusal costs a shared
  // rate-limit check rather than a password hash — scrypt is deliberately
  // expensive, and an unauthenticated endpoint that runs it before deciding
  // whether to serve the request has handed out its own CPU as the attack.
  let limit
  try {
    limit = await signupRateLimiter.check(request.headers)
  } catch (error) {
    // The address budget is fail-closed when its store or proxy configuration
    // is unavailable. Do not log the error message; it can contain request data.
    console.error('[signup] rate limit unavailable', JSON.stringify({ name: error?.name, code: error?.code }))
    return NextResponse.json({ success: false, error: 'SIGNUP_UNAVAILABLE' }, { status: 503 })
  }
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: 'RATE_LIMITED' },
      { status: 429, headers: { 'retry-after': String(limit.retryAfterSeconds) } },
    )
  }

  const body = await readBody(request)
  const password = typeof body?.password === 'string' ? body.password : ''

  let person
  try {
    // Before anything is written: a closed deployment answers the same for every
    // address, so it says nothing about which ones hold an account.
    await assertSignupAllowed({ email: body?.email, inviteToken: body?.inviteToken })
    person = await createAccount({
      email: body?.email,
      displayName: body?.displayName,
      password,
    })
  } catch (error) {
    // Only the codes the service raises deliberately reach the caller. Anything
    // else is server state and says so — a 500 reported as a validation failure
    // sends someone editing a field that was never the problem.
    if (error?.status && error?.code) {
      return NextResponse.json({ success: false, error: error.code }, { status: error.status })
    }
    // Say why on the server: this 503 used to swallow the cause entirely. Only the
    // error class and code are logged: Prisma messages can echo request values.
    console.error('[signup] unexpected failure', JSON.stringify({ name: error?.name, code: error?.code }))
    return NextResponse.json({ success: false, error: 'SIGNUP_UNAVAILABLE' }, { status: 503 })
  }

  // The session comes from FR-046's minting path, called rather than
  // reimplemented: one place issues sessions, so a change to how they are
  // signed, persisted or revoked cannot apply to one door and not the other.
  //
  // Signing in here rather than returning to /login is FR-120's decision: the
  // alternative sends a person to retype the password they chose seconds ago.
  let session
  try {
    session = await authenticateUser({ username: person.email, password })
  } catch {
    session = { success: false }
  }

  // The account exists either way — it was committed above — so a failure to
  // mint a session is reported as what it is rather than rolled back into
  // "signup failed". Telling someone their account was not created, when it
  // was, sends them to try again and meet EMAIL_TAKEN on their own address.
  if (!session?.success) {
    return NextResponse.json(
      { success: true, user: person, session: false, redirect: '/login' },
      { status: 201 },
    )
  }

  const response = NextResponse.json(
    {
      success: true,
      user: { id: person.id, code: person.code, displayName: person.displayName },
      session: true,
      redirect: ONBOARDING_STEP_PATHS.PROFILE,
    },
    { status: 201 },
  )
  // No `maxAge`: AC-046-15's default is a browser-session cookie, and signup
  // carries no "remember me" tick to opt into the seven days. The signed token
  // still expires at SESSION_MAX_AGE_SECONDS either way — this chooses only how
  // long the browser keeps it.
  response.cookies.set(AUTH_SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  })
  return response
}
