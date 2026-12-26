// @req FR-315 — save a Branch’s shift settings.
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { saveShiftPolicy } from '@/modules/shifts/application/setup-service'

export const dynamic = 'force-dynamic'

export async function PUT(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return saveShiftPolicy(await request.json(), { viewer })
  })
}
