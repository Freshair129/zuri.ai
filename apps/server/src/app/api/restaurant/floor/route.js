// @req FR-311, FR-312 — the staff floor plan: published version, table states and staff on duty.
// @spec ADR-131; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { getFloorView, listFloorBranches } from '@/modules/restaurant/application/floor-view-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const params = queryParams(request)
    // Without a Branch the page asks which Branches it may open.
    return params.branchId ? getFloorView(params, { viewer }) : listFloorBranches(params, { viewer })
  })
}
