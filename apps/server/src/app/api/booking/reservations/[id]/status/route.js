// @req FR-309 — move a reservation between states.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { setReservationStatus } from '@/modules/booking/application/reservation-service'

export const dynamic = 'force-dynamic'

export async function POST(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return setReservationStatus((await params).id, await request.json(), { viewer })
  })
}
