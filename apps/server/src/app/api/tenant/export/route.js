// @req FR-298 — read-only portable export of the viewer's own Tenant, OWNER only.
// @spec SEC-001, SEC-003, BR-008
// @tested tests/integration/tenant-data-export.test.js
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { exportTenantData } from '@/modules/identity/tenant-data-export-service'

export const dynamic = 'force-dynamic'

export async function GET(request, options = {}) {
  return handle(async () => {
    const viewer = options.viewer ?? await (options.resolveViewer ?? resolveRequestViewer)(request)
    const params = new URL(request.url).searchParams
    const body = await exportTenantData({
      viewer,
      tenantId: params.get('tenantId') || null,
      collection: params.get('collection') || null,
      cursor: params.get('cursor') || null,
    })
    return Response.json(body, {
      headers: {
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="zuri-tenant-export-${body.tenant.code}.json"`,
      },
    })
  })
}
