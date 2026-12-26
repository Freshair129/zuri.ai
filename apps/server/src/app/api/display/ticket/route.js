// @req FR-310 — a customer's own place from the QR token. No session.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../_helpers'
import { getTicketPlace } from '@/modules/booking/application/queue-service'
import { bearerToken } from '../bearer'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => Response.json(
    await getTicketPlace(bearerToken(request)), { headers: { 'Cache-Control': 'no-store' } },
  ))
}
