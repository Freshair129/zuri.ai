import { handle } from '@/app/api/_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { rotateServiceCredential } from '@/modules/identity/api-access-auth'

// @req FR-317 — the same authority that mints replaces a service credential. The
//   new secret appears once in this response; the old one keeps working for the
//   requested overlap (default 24 hours, at most 7 days).
// @spec SEC-006, SEC-001, SEC-008, ADR-133
// @tested tests/unit/api-access-key-routes.test.js

export const dynamic = 'force-dynamic'

export async function POST(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const body = await request.json().catch(() => ({}))
    return rotateServiceCredential(params?.id, { viewer, overlapHours: body?.overlapHours, expiresAt: body?.expiresAt })
  })
}
