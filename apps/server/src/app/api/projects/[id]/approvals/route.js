import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { listProjectApprovals } from '@/modules/project-manager/application/delivery-governance-read'

// @req FR-302 — one Project's approval requests across execution runs.
// @spec ADR-103, SEC-001, SEC-008
// @tested tests/integration/delivery-governance-read.test.js

export const dynamic = 'force-dynamic'

export async function GET(request, { params }) {
  return handle(async () => {
    const { id } = await Promise.resolve(params)
    return listProjectApprovals(id, { viewer: await resolveRequestViewer(request) })
  })
}
