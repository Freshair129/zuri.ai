// @req FR-315 — Branches, venue settings, templates and people for the schedule screens.
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { getShiftSetup } from '@/modules/shifts/application/setup-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return getShiftSetup(queryParams(request), { viewer })
  })
}
