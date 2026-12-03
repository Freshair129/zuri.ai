import { NextResponse } from 'next/server'
import { buildOpenApiDocument } from '@/modules/project-manager/api-docs/openapi'
import { renderApiReferenceHtml } from '@/modules/project-manager/api-docs/reference-html'
import { refuseUnlessMayReadDocs } from '@/modules/project-manager/api-docs/docs-access'

export const dynamic = 'force-dynamic'

// @req FR-019 — a readable HTML reference rendered from the same generated
// OpenAPI document as /api/docs: no new dependency, no script, no external CDN.
// `?lang=th` switches the labels and operation summaries to Thai.
// @spec SEC-006 — same access rule as /api/docs (loopback, session or API key).
// @tested tests/unit/api-reference-page.test.js

export async function GET(request) {
  const refusal = await refuseUnlessMayReadDocs(request)
  if (refusal) return refusal

  const url = new URL(request.url)
  const lang = url.searchParams.get('lang') === 'th' ? 'th' : 'en'
  const html = renderApiReferenceHtml(buildOpenApiDocument({ serverUrl: url.origin }), { lang })
  return new NextResponse(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
