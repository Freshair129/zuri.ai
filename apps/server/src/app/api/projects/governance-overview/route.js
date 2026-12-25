import { z } from 'zod'
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { getGovernanceOverview } from '@/modules/project-manager/application/delivery-governance-read'

// @req FR-305 — the Business-level Project picker of Delivery Governance.
// @spec SEC-001, SEC-008
// @tested tests/integration/delivery-governance-read.test.js

export const dynamic = 'force-dynamic'

const zQuery = z.object({ businessId: z.string().trim().min(1).max(200) }).strict()

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { businessId } = zQuery.parse(queryParams(request))
    return getGovernanceOverview(businessId, { viewer })
  })
}
