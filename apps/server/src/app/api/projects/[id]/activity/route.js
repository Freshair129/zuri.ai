import { z } from 'zod'
import { handle, queryParams } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { ACTIVITY_MAX_LIMIT, listProjectActivity } from '@/modules/project-manager/application/delivery-governance-read'

// @req FR-304 — one Project's activity, without audit payloads.
// @spec SEC-001, SEC-008
// @tested tests/integration/delivery-governance-read.test.js

export const dynamic = 'force-dynamic'

const zQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(ACTIVITY_MAX_LIMIT).optional(),
  entityType: z.string().regex(/^[A-Z][A-Z_]{0,63}$/).optional(),
}).strict()

export async function GET(request, { params }) {
  return handle(async () => {
    const { id } = await Promise.resolve(params)
    const viewer = await resolveRequestViewer(request)
    return listProjectActivity(id, { ...zQuery.parse(queryParams(request)), viewer })
  })
}
