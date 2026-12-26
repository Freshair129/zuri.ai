// @req FR-310 — revoke a queue display.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { revokeDisplayDevice } from '@/modules/identity/display-device-service'

export const dynamic = 'force-dynamic'

export async function POST(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return revokeDisplayDevice((await params).id, await request.json(), { viewer })
  })
}
