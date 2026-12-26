// @req FR-309 — record damage or closure.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { createResourceBlock } from '@/modules/booking/application/resource-service'

export const dynamic = 'force-dynamic'

export async function POST(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return createResourceBlock({ ...await request.json(), resourceId: (await params).id }, { viewer })
  })
}
