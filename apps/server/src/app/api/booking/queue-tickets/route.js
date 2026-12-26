// @req FR-310 — issue and list walk-in queue tickets.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { issueQueueTicket, listQueueTickets } from '@/modules/booking/application/queue-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listQueueTickets(queryParams(request), { viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return issueQueueTicket(await request.json(), { viewer })
  })
}
