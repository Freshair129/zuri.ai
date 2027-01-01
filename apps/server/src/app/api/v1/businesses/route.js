// @req FR-318 — GET /api/v1/businesses, the first read of the public surface: the
// Businesses the calling service credential is bound to.
// @spec ADR-133, SEC-001
// @tested tests/integration/fr318-public-api.test.js

import { listBoundBusinesses } from '@/modules/business/application/business-public-read'
import { LIST_BUSINESSES } from '@/modules/integration/public-api/contract'
import { publicRead } from '@/modules/integration/public-api/http'
import { decodeCursor, toPage } from '@/modules/integration/public-api/pagination'

export const dynamic = 'force-dynamic'

export const GET = publicRead(LIST_BUSINESSES, async ({ viewer, query }) => {
  const rows = await listBoundBusinesses({
    tenantId: viewer.tenantId,
    businessIds: viewer.businessIds,
    after: decodeCursor(query.cursor),
    take: query.limit + 1,
  })
  return toPage(rows, query.limit)
})
