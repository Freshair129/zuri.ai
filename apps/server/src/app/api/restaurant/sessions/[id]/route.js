// @req FR-311 — move, extend, close or clear one table session.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { updateSession } from '@/modules/restaurant/application/session-service'

export const dynamic = 'force-dynamic'

export async function PATCH(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { id } = await params
    return updateSession(id, await request.json(), { viewer })
  })
}
