import { handleLock } from '../_respond'
import { lockCounter, readPosSession } from '@/modules/identity/pos-lock-service'

// @req FR-301 — the manual lock button (and the client's own idle timer).
// @spec SDD-115, ADR-127
// @tested tests/integration/pos-screen-lock.test.js

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handleLock(async () => lockCounter(await readPosSession(request, { touch: false })))
}
