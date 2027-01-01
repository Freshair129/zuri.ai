// @req FR-318 — what an outside service may read about its own Businesses: only
// the ACTIVE ones its credential is bound to, inside the credential's Tenant, and
// only the published fields.
// @spec SEC-001, ADR-133
// @tested tests/integration/fr318-public-api.test.js

import prisma from '../../../lib/db.js'

export function listBoundBusinesses({ tenantId, businessIds, after, take, db = prisma }) {
  return db.business.findMany({
    where: { tenantId, status: 'ACTIVE', id: { in: businessIds, ...(after && { gt: after }) } },
    orderBy: { id: 'asc' },
    take,
    select: { id: true, code: true, name: true },
  })
}
