import { httpError } from '@/app/api/_helpers'
import { resolveViewer } from './resolve-viewer'
import { createSessionPort } from './session-port'
import { attenuateViewerForPin } from './pin-viewer'

// @req FR-046 — every protected request resolves one trusted viewer and fails closed.
// @req FR-301 — 423 for a locked counter; a PIN Session is refused unless the
// route allows it, and then resolves to the counter Business only.
// @spec ADR-017, ADR-127, SDD-024, SDD-115, SEC-008
// @tested tests/unit/fr046-session-port.test.js, tests/integration/pos-screen-lock.test.js

export async function resolveRequestViewer(
  request,
  { allowPinSession = false, sessionPort = createSessionPort({ allowPinSession }), resolve = resolveViewer } = {}
) {
  let session
  try {
    session = await sessionPort.read(request)
  } catch {
    throw httpError(503, 'SESSION_UNAVAILABLE')
  }

  if (session?.state === 'LOCKED') throw httpError(423, 'SESSION_LOCKED')
  if (session?.state === 'PIN_RESTRICTED' || (session?.pinSession && !allowPinSession)) {
    throw httpError(403, 'PIN_SESSION_RESTRICTED')
  }

  if (!session || session.state !== 'AUTHENTICATED') {
    throw httpError(401, 'AUTH_REQUIRED')
  }

  try {
    if (session.pinSession) {
      return attenuateViewerForPin(await resolve({ principalId: session.principalId }), session.counter.businessId)
    }
    return await resolve({
      principalId: session.principalId,
      platformGrant: session.platformGrant === true,
      ...(session.superadminGrant === true ? { superadminGrant: true } : {}),
    })
  } catch (error) {
    if (Number(error?.status)) throw error
    if (/principal (?:was not found|is required)/i.test(error?.message || '')) {
      throw httpError(401, 'AUTH_REQUIRED')
    }
    throw httpError(503, 'SESSION_UNAVAILABLE')
  }
}
