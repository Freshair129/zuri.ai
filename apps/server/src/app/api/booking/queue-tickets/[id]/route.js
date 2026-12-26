// @req FR-310 — call, skip, seat or cancel a ticket.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { setQueueTicketStatus } from '@/modules/booking/application/queue-service'

export const dynamic = 'force-dynamic'

export async function PATCH(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return setQueueTicketStatus((await params).id, await request.json(), { viewer })
  })
}
