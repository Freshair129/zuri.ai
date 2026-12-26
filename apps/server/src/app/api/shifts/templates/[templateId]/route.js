// @req FR-315 — archive a shift template.
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { updateShiftTemplate } from '@/modules/shifts/application/setup-service'

export const dynamic = 'force-dynamic'

export async function PATCH(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { templateId } = await params
    return updateShiftTemplate(templateId, await request.json(), { viewer })
  })
}
