// @req FR-315 — set a person’s working term (regular, part time, temporary).
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { setStaffTerm } from '@/modules/shifts/application/setup-service'

export const dynamic = 'force-dynamic'

export async function PUT(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return setStaffTerm(await request.json(), { viewer })
  })
}
