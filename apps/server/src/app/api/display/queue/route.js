// @req FR-310 — numbers for a paired display. Device token only, no session.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../_helpers'
import { authenticateDisplayDevice } from '@/modules/identity/display-device-service'
import { getQueueBoard } from '@/modules/booking/application/queue-service'
import { bearerToken } from '../bearer'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const scope = await authenticateDisplayDevice(bearerToken(request), { headers: request.headers })
    return Response.json(await getQueueBoard(scope), { headers: { 'Cache-Control': 'no-store' } })
  })
}
