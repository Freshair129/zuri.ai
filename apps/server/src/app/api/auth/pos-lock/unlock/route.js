import { NextResponse } from 'next/server'
import { handleLock } from '../_respond'
import { AUTH_SESSION_COOKIE } from '@/modules/identity/auth-service'
import { readPosSession, unlockCounter } from '@/modules/identity/pos-lock-service'

// @req FR-301 — unlock a locked counter with a staff PIN. Needs the live locked
// counter cookie; answers with the cookie of the new PIN Session.
// @spec SDD-115, ADR-127; SEC-018
// @tested tests/integration/pos-screen-lock.test.js

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handleLock(async () => {
    const session = await readPosSession(request, { touch: false })
    const body = await request.json().catch(() => ({}))
    const { token, maxAge, user } = await unlockCounter(session, body)
    const response = NextResponse.json({ user })
    response.cookies.set(AUTH_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      ...(maxAge == null ? {} : { maxAge }),
    })
    return response
  })
}
