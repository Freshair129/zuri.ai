// @req FR-312 — assignable staff and this shift's assignments; add one.
// @spec ADR-130 section 7; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { assignStaff, listStaff } from '@/modules/restaurant/application/staff-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listStaff(queryParams(request), { viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return assignStaff(await request.json(), { viewer })
  })
}
