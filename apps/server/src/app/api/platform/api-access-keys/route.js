import { z } from 'zod'
import { handle } from '@/app/api/_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { listApiAccessKeys, mintApiAccessKey } from '@/modules/identity/api-access-auth'

// @req FR-106 — an installation operator, or an owner in the named Tenant
//   (FR-074(b)), mints a Tenant-bound Enterprise API key. The raw secret
//   appears exactly once, in this authenticated response, for handover to the
//   integrator's own secret storage — it is stored digest-only and can never
//   be read back, only reissued. Minting is audited without token material.
//   GET lists what the same authority already minted — metadata only, never key
//   material — because until it existed the revoke route was reachable only
//   from an id somebody had written down (D2-domain-identity-22).
// @req FR-317 — a body naming scopes, businessIds or expiresAt mints a scoped
//   service credential instead; all three are then required.
// @spec SEC-006, SEC-001, SEC-008, ADR-047, ADR-133
// @tested tests/unit/api-access-key-routes.test.js,
//   tests/integration/fr106-api-access-key-listing.test.js

export const dynamic = 'force-dynamic'

// Unknown fields are refused: a misspelled grant field must not be dropped and
// leave an unrestricted, non-expiring Tenant key behind. Values are checked by
// the service.
const mintBody = z.object({
  label: z.any(),
  tenantId: z.any(),
  scopes: z.any(),
  businessIds: z.any(),
  expiresAt: z.any(),
}).strict()

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listApiAccessKeys({ viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const body = await request.json().catch(() => ({}))
    const { label, tenantId, scopes, businessIds, expiresAt } = mintBody.parse(body ?? {})
    return mintApiAccessKey({ label, tenantId, viewer, scopes, businessIds, expiresAt })
  })
}
