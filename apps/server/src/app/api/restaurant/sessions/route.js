// @req FR-311 — seat a walk-in party, a queue ticket or a reservation.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { openSession } from '@/modules/restaurant/application/session-service'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return openSession(await request.json(), { viewer })
  })
}
