import { NextResponse } from 'next/server'
import { buildOpenApiDocument } from '@/modules/project-manager/api-docs/openapi'
import { refuseUnlessMayReadDocs } from '@/modules/project-manager/api-docs/docs-access'

export const dynamic = 'force-dynamic'

// @req FR-019 — machine-readable API contract, generated from the live Zod
// schemas on every request so it can never fall behind the validation.
// @req FR-106 — a non-loopback request may now authenticate with an Enterprise
// API access key (any Tenant's — the contract carries no tenant data) instead
// of a session, so an integrator can fetch the spec with the same credential
// they call the API with; an invalid or revoked key falls through to the
// session seam and gets the identical refusal an unauthenticated caller gets.
// @spec SEC-006 — exact loopback hosts may fetch the local contract without a
// session; every non-loopback request must resolve a trusted identity (ADR-003).
// The rule itself lives in docs-access.js and is shared with /api/docs/reference.
// @tested tests/unit/public-read-route-auth.test.js, tests/integration/enterprise-api-auth.test.js

export async function GET(request) {
  const refusal = await refuseUnlessMayReadDocs(request)
  if (refusal) return refusal

  const url = new URL(request.url)
  const doc = buildOpenApiDocument({ serverUrl: url.origin })
  return NextResponse.json(doc, {
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' },
  })
}
