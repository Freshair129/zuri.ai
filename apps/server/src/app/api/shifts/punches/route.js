// @req FR-316 — a shift manager records a punch on someone’s behalf.
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { recordManagerPunch } from '@/modules/shifts/application/punch-service'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return recordManagerPunch(await request.json(), { viewer })
  })
}
