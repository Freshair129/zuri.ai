// @req FR-309 — staff-entered reservations.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { createReservation, listReservations } from '@/modules/booking/application/reservation-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listReservations(queryParams(request), { viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return createReservation(await request.json(), { viewer })
  })
}
