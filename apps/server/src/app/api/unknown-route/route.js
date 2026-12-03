import { NextResponse } from 'next/server'

// @req FR-044 — an unknown /api path answers as an API: a JSON 404 body, not the
//   HTML "page not found" screen meant for people. `next.config.js` rewrites any
//   /api/* request that no route handler claims to this one (a *fallback*
//   rewrite, so it is consulted only after every real route and dynamic segment
//   has been tried; no existing endpoint's contract changes).
// @spec ADR-015, SDD-022
// @tested tests/unit/api-unknown-route.test.js

export const dynamic = 'force-dynamic'

function notFound() {
  return NextResponse.json(
    { error: 'Not found', code: 'NOT_FOUND' },
    { status: 404, headers: { 'Cache-Control': 'no-store' } },
  )
}

export const GET = notFound
export const POST = notFound
export const PUT = notFound
export const PATCH = notFound
export const DELETE = notFound
export const OPTIONS = notFound
