// @req FR-045 - authorized managed local-file content read.
// @spec SDD-023, SEC-007
// @tested tests/unit/fr045-api-ui-contract.test.js
// @req FR-046 — protected API identity comes from the trusted request session.
// @spec ADR-017, SDD-024, SEC-008
// @tested tests/unit/fr046-api-ui-contract.test.js
// @req FR-045 — stored content never runs as the application: the stored mime is
// client-declared, so only raster images and PDF render inline, any text/* is served
// as plain text, everything else downloads, and every response carries nosniff and a
// sandboxing CSP.
// @tested tests/unit/file-content-route-headers.test.js
// @req FR-045 — a failed read answers with a known refusal or a generic error:
// filesystem and storage failures carry absolute paths and object keys, so their
// text is logged server-side and never returned to the caller.
// @spec SEC-007
// @tested tests/unit/file-content-route-errors.test.js
import { handle, httpError, internalErrorResponse } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { resolveFileAssetContent } from '@/modules/project-manager/application/file-asset-service'

export const dynamic = 'force-dynamic'

// Types a browser renders without executing anything. SVG is deliberately absent:
// it is XML that can carry script. The File Manager still previews SVG through
// <img>, which never executes it and ignores Content-Disposition.
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'application/pdf'])
// `sandbox` gives the document a unique opaque origin even if a browser renders it.
// PDF is exempt: Chromium refuses to start its PDF viewer inside a sandboxed document.
const SANDBOX_CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"

function presentation(mime) {
  const type = String(mime || '').split(';')[0].trim().toLowerCase()
  if (INLINE_TYPES.has(type)) return { type, disposition: 'inline', csp: type === 'application/pdf' ? null : SANDBOX_CSP }
  if (type.startsWith('text/')) return { type: 'text/plain; charset=utf-8', disposition: 'inline', csp: SANDBOX_CSP }
  if (type === 'image/svg+xml') return { type, disposition: 'attachment', csp: SANDBOX_CSP }
  return { type: 'application/octet-stream', disposition: 'attachment', csp: SANDBOX_CSP }
}

// The refusals `resolveFileAssetContent` raises on purpose. Their text names a
// rule or a state, never a location, so it is safe to return. Anything else —
// a filesystem error, an object-storage error, a database error — is unexpected
// here and answers with the shared generic 500.
const KNOWN_REFUSALS = [
  [/^File asset not found$/, 404],
  [/^Active local workspace mount not found$/, 404],
  [/^Business access denied \(not visible\)$/, 400],
  [/^File asset is [A-Z_]+$/, 400],
  [/^Only active local files and managed blobs expose managed content$/, 400],
  [/^Managed blob reference is missing$/, 400],
  [/^Recovered managed blob content evidence is invalid$/, 400],
]
// Local-file errors that are path-free by construction (local-files/mount-policy.js,
// local-files/path-security.js) and carry the status their author chose.
const PATH_FREE_LOCAL_ERRORS = new Set(['LocalFileAccessError', 'LocalPathSecurityError', 'LocalFilesystemError'])

function knownRefusal(error) {
  const message = typeof error?.message === 'string' ? error.message : ''
  const status = Number(error?.status)
  if (PATH_FREE_LOCAL_ERRORS.has(error?.name) && status >= 400 && status < 500) return httpError(status, message)
  const known = KNOWN_REFUSALS.find(([pattern]) => pattern.test(message))
  return known ? httpError(known[1], message) : null
}

export async function GET(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    let resolved
    try {
      resolved = await resolveFileAssetContent(params.id, { visibleBusinessIds: viewer.visibleBusinessIds })
    } catch (error) {
      const refusal = knownRefusal(error)
      if (refusal) throw refusal
      return internalErrorResponse(error)
    }
    const { asset, content } = resolved
    const safeName = asset.name.replace(/["\r\n]/g, '_')
    const { type, disposition, csp } = presentation(asset.mime)
    const headers = {
      'Content-Type': type,
      'Content-Length': String(content.length),
      'Content-Disposition': `${disposition}; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    }
    if (csp) headers['Content-Security-Policy'] = csp
    return new Response(content, { headers })
  })
}
