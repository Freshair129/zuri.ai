// @req FR-318 — GET /api/v1/openapi.json, the public contract. It holds no Tenant
// data, so it needs no credential; it is closed with the rest of the surface.
// @spec ADR-133
// @tested tests/integration/fr318-public-api.test.js

import { NextResponse } from 'next/server'
import { publicApiEnabled, publicApiRefusal } from '@/modules/integration/public-api/http'
import { buildPublicOpenApiDocument } from '@/modules/integration/public-api/openapi'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (!publicApiEnabled()) return publicApiRefusal('NOT_FOUND')
  return NextResponse.json(buildPublicOpenApiDocument(), { headers: { 'Cache-Control': 'no-store' } })
}
