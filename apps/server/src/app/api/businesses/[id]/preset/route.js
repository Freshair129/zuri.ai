// @req FR-308 — apply a business-type preset.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { applyBusinessPreset } from '@/modules/business/application/business-capability-service'

export const dynamic = 'force-dynamic'

export async function POST(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return applyBusinessPreset((await params).id, await request.json(), { viewer })
  })
}
