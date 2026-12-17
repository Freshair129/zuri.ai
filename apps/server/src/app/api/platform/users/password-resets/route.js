import { handle } from '@/app/api/_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { mintPasswordReset } from '@/modules/identity/auth-service'

// @req FR-104 — the installation operator, or an owner of a Business the target
//   actively belongs to and whose whole standing lies inside that owner's scope,
//   mints a single-use reset token for one Person. The raw
//   token appears exactly once, in this authenticated response, for out-of-band
//   handover — no public route ever returns one.
// @spec SDD-054, SEC-008, SEC-014
// @tested tests/unit/password-reset-routes.test.js,
//   tests/integration/tenant-relationship-boundary.test.js

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const body = await request.json().catch(() => ({}))
    return mintPasswordReset({ targetPersonId: body?.personId, viewer })
  })
}
