import { SAME_ORIGIN_WRITE_METHODS } from './same-origin-write.js'

// @req FR-252 — one request-body ceiling for every API write, applied in the same
//   middleware seam as the Origin check, judged from headers only.
// @req FR-224 — an oversized or unmeasurable write is refused before it spends
//   per-viewer API budget (and before the limiter's database round trip).
// @spec ADR-097, ADR-058; SEC-006 — bounded input, no body read, never throws.
// @tested tests/unit/identity/request-body-limit.test.js, tests/unit/identity/request-body-limit-middleware.test.js

// This module is imported by middleware for EVERY /api request. Like api-rate-limit.js
// it must stay pure: no database client, no `@/` alias, no route or domain imports.
// The byte values below are therefore COPIES of limits that live next to the routes
// that enforce them; tests/unit/identity/request-body-limit.test.js reads each route-side
// constant (or the route source for inline literals) and fails when a copy drifts.

const KIB = 1024
const MIB = 1024 * KIB

/** Writes the cap applies to: the same four methods the Origin check guards. */
export const REQUEST_BODY_LIMIT_METHODS = SAME_ORIGIN_WRITE_METHODS

/** Default cap for every API write that has no entry in the route table below. */
export const DEFAULT_MAX_BODY_BYTES = 1 * MIB
/** `ZURI_API_MAX_BODY_BYTES` may move only the default, and only inside this range. */
export const MIN_CONFIGURED_MAX_BODY_BYTES = 64 * KIB
export const MAX_CONFIGURED_MAX_BODY_BYTES = 16 * MIB
export const MAX_BODY_BYTES_ENV = 'ZURI_API_MAX_BODY_BYTES'

/** Extra bytes a multipart/form-data envelope adds around the single file part. */
export const MULTIPART_OVERHEAD_BYTES = 1 * MIB

/** Standard base64 length of `rawBytes` (4 output bytes per 3 input bytes, padded). */
const base64Length = rawBytes => 4 * Math.ceil(rawBytes / 3)

export const REQUEST_BODY_LIMIT_CODES = Object.freeze({
  tooLarge: 'REQUEST_BODY_TOO_LARGE',
  lengthInvalid: 'REQUEST_BODY_LENGTH_INVALID',
  lengthRequired: 'REQUEST_BODY_LENGTH_REQUIRED',
})

/**
 * Ordered route table: the FIRST entry whose `pattern` and `methods` match wins; a
 * route with no entry gets the default cap.
 *
 * `maxBytes` is never below the limit the route enforces itself (that tighter rule
 * stays in the route and still answers with the route's own error code for a
 * chunked or under-cap body). `routeBounded: true` marks routes that read the body
 * as a bounded stream and stop at their own limit; only those may be sent with
 * `Transfer-Encoding: chunked` and no Content-Length. Every other write must
 * declare its length, because middleware cannot judge a stream it must not read.
 *
 * Entries whose route limit is under the 1 MiB default still carry an explicit
 * 1 MiB so that lowering `ZURI_API_MAX_BODY_BYTES` can never break a provider
 * webhook, a signed delivery or a bounded service call.
 *
 * Next.js 15.5 clones a request body for middleware and silently truncates it at
 * `experimental.middlewareClientMaxBodySize` (10 MiB by default, next.config.js
 * leaves it untouched). A cap above that value is therefore a ceiling the route may
 * accept, not a promise that the whole body arrives; see the PR notes.
 */
export const REQUEST_BODY_LIMIT_ROUTES = Object.freeze([
  // ---- multipart/form-data uploads: the route's file ceiling + envelope headroom ----
  {
    id: 'assets-evidence',
    pattern: /^\/api\/assets\/evidence\/?$/,
    methods: ['POST'],
    maxBytes: 20 * MIB + MULTIPART_OVERHEAD_BYTES,
    // src/app/api/assets/evidence/route.js `file.size > 20 * 1024 * 1024`
    // (ASSET_EVIDENCE_MAX_BYTES in modules/asset-management/domain/evidence-policy.js)
    mirrors: '20 MiB evidence file + multipart overhead',
  },
  {
    id: 'assets-import-xlsx',
    pattern: /^\/api\/assets\/import\/xlsx\/?$/,
    methods: ['POST'],
    maxBytes: 10 * MIB + MULTIPART_OVERHEAD_BYTES,
    // src/app/api/assets/import/xlsx/route.js `file.size > 10 * 1024 * 1024`
    mirrors: '10 MiB workbook + multipart overhead',
  },
  {
    id: 'import-xlsx',
    pattern: /^\/api\/import\/xlsx\/?$/,
    methods: ['POST'],
    maxBytes: 10 * MIB + MULTIPART_OVERHEAD_BYTES,
    // src/app/api/import/xlsx/route.js enforces NO size of its own. It is held to the
    // same 10 MiB workbook ceiling as its sibling assets/import/xlsx route.
    mirrors: 'no route limit; 10 MiB workbook like assets/import/xlsx + multipart overhead',
  },
  {
    id: 'inventory-catalog-intakes-xlsx',
    pattern: /^\/api\/inventory\/catalog-intakes\/xlsx\/?$/,
    methods: ['POST'],
    maxBytes: 5 * MIB + MULTIPART_OVERHEAD_BYTES,
    // src/app/api/inventory/catalog-intakes/xlsx/route.js `MAX_BYTES = 5 * 1024 * 1024`
    mirrors: '5 MiB workbook + multipart overhead',
  },
  {
    id: 'procurement-cost-sheets-xlsx',
    pattern: /^\/api\/procurement\/cost-sheets\/xlsx\/?$/,
    methods: ['POST'],
    maxBytes: 5 * MIB + MULTIPART_OVERHEAD_BYTES,
    // src/app/api/procurement/cost-sheets/xlsx/route.js `MAX_BYTES = 5 * 1024 * 1024`
    mirrors: '5 MiB workbook + multipart overhead',
  },

  // ---- JSON bodies that legitimately carry file content ----
  {
    id: 'files-create',
    pattern: /^\/api\/files\/?$/,
    methods: ['POST'],
    maxBytes: base64Length(32 * MIB) + 64 * KIB,
    // POST /api/files carries `contentBase64` for a LOCAL_FILE and the route enforces no
    // size. The ceiling is the repository's existing managed-content maximum,
    // RECOVERY_CONTENT_MAX_BYTES (32 MiB, managed-blob-recovery-contract.js), as base64
    // plus 64 KiB of JSON fields.
    mirrors: 'no route limit; 32 MiB managed content as base64 + 64 KiB metadata',
  },
  {
    id: 'knowledge-ingestions',
    pattern: /^\/api\/knowledge\/ingestions\/?$/,
    methods: ['POST'],
    maxBytes: 4 * MIB,
    // KNOWLEDGE_ADMISSION_MAX_CONTENT_BYTES = 1 MiB of inline text (FILE sources carry an
    // asset id, not bytes). 4x leaves room for JSON escaping of that text plus fields.
    mirrors: '1 MiB inline text content x4 for JSON escaping and fields',
  },
  {
    id: 'ingest-documents',
    pattern: /^\/api\/ingest\/documents\/?$/,
    methods: ['POST'],
    maxBytes: 4 * MIB,
    // document-intake-contract.js bounds `fields` to 10,000 entries but no bytes; this
    // is that contract's realistic worst case (~300 B per field + warnings).
    mirrors: 'no route limit; 10,000-field intake contract',
  },
  {
    id: 'bulk-rows-json',
    pattern: /^\/api\/(?:inventory\/catalog-intakes|procurement\/cost-sheets)\/(?:preview|commit)\/?$|^\/api\/assets\/import\/sheets\/?$/,
    methods: ['POST'],
    maxBytes: 4 * MIB,
    // The parsed form of the 5 MiB workbooks above: CATALOG_INTAKE_MAX_ITEMS = 500 items,
    // zSupplierCostSheetEnvelope lines <= 5000, asset sheet snapshot rows <= 500.
    mirrors: 'JSON of <= 500 catalog items / <= 5000 cost-sheet lines / <= 500 sheet rows',
  },
  {
    id: 'backup-import',
    pattern: /^\/api\/backup\/import\/?$/,
    methods: ['POST'],
    maxBytes: 128 * MIB,
    // The route enforces no size: it takes a whole-installation JSON snapshot. The
    // ceiling is maxPackageBytes of MANAGED_BLOB_TRANSFER_CODEC_PROFILE (128 MiB), the
    // largest backup artifact the repository defines. Installation-operator only.
    mirrors: 'no route limit; 128 MiB = managed-blob transfer maxPackageBytes',
  },

  // ---- pipelines and MCP: bodies the route already bounds at 1 MiB ----
  {
    id: 'import-pipeline',
    pattern: /^\/api\/import\/(?:bundle\/|meeting-actions\/)?(?:dry-run|commit)\/?$/,
    methods: ['POST'],
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    // readPipelineBody callers: plan-delta-service.js / bundle-handoff-service.js refuse a
    // body over 1024 * 1024 (PAYLOAD_LIMIT 413).
    mirrors: '1 MiB PAYLOAD_LIMIT of readPipelineBody routes (env-immune)',
  },
  {
    id: 'mcp',
    pattern: /^\/api\/mcp\/?$/,
    methods: ['POST'],
    maxBytes: 2 * MIB,
    // plan_dry_run / plan_commit embed a plan the service caps at 1 MiB; a JSON-RPC
    // envelope and escaping make the wire body slightly larger.
    mirrors: '1 MiB embedded plan + JSON-RPC envelope',
  },

  // ---- routes that stream and stop at their own limit (chunked is allowed) ----
  {
    id: 'line-oa-webhook',
    pattern: /^\/api\/line-oa\/accounts\/[^/]+\/webhook\/?$/,
    methods: ['POST'],
    maxBytes: 1 * MIB,
    routeBounded: true,
    // route.js `size > 1024 * 1024` -> LINE_BODY_TOO_LARGE. HMAC is over the raw body.
    mirrors: '1 MiB LINE webhook body',
  },
  {
    id: 'notion-webhook',
    pattern: /^\/api\/integrations\/notion\/webhook\/?$/,
    methods: ['POST'],
    maxBytes: 1 * MIB,
    routeBounded: true,
    // NOTION_WEBHOOK_BODY_LIMIT_BYTES = 1024 * 1024
    mirrors: '1 MiB Notion webhook body',
  },
  {
    id: 'office-design-package',
    pattern: /^\/api\/businesses\/[^/]+\/office-designs\/?$/,
    methods: ['POST'],
    maxBytes: 100_000_000,
    routeBounded: true,
    // OFFICE_MAX_BYTES = 100_000_000 (modules/business/office-design/verify.js)
    mirrors: '100,000,000-byte Office design package',
  },
  {
    id: 'backup-transfer-preview',
    pattern: /^\/api\/backup\/transfers\/preview\/?$/,
    methods: ['POST'],
    maxBytes: 128 * MIB,
    routeBounded: true,
    // MANAGED_BLOB_TRANSFER_CODEC_PROFILE.maxPackageBytes = 128 MiB (a tar package)
    mirrors: '128 MiB managed-blob transfer package',
  },
  {
    id: 'backup-transfer-json',
    pattern: /^\/api\/backup\/transfers\/(?:export|[^/]+\/(?:confirm|inspect|abandon))\/?$/,
    methods: ['POST'],
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    routeBounded: true,
    // managed-blob-transfer-http.js JSON_MAX_BYTES = 64 KiB
    mirrors: '64 KiB transfer control JSON (env-immune 1 MiB)',
  },
  {
    id: 'file-recovery-stage',
    pattern: /^\/api\/files\/[^/]+\/recovery-operations\/[^/]+\/stage\/?$/,
    methods: ['POST'],
    maxBytes: 32 * MIB + 64 * KIB + 8192,
    routeBounded: true,
    // RECOVERY_CONTENT_MAX_BYTES + RECOVERY_DESCRIPTOR_MAX_BYTES + 8192 (boundedBody in
    // managed-blob-recovery-http.js for the multipart stage upload)
    mirrors: '32 MiB recovered content + 64 KiB descriptor + 8192 multipart overhead',
  },
  {
    id: 'file-recovery-json',
    pattern: /^\/api\/files\/[^/]+\/recovery-operations(?:\/[^/]+\/(?:preview|confirm|inspect|abandon))?\/?$/,
    methods: ['POST'],
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    routeBounded: true,
    // RECOVERY_DESCRIPTOR_MAX_BYTES = 64 KiB
    mirrors: '64 KiB recovery descriptor JSON (env-immune 1 MiB)',
  },
  {
    id: 'credential-routes',
    pattern: /^\/api\/(?:line-oa\/connections(?:\/[^/]+\/credential(?:\/(?:revoke|validate))?)?|integration\/model-providers(?:\/[^/]+\/(?:revoke|validate))?)\/?$/,
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    routeBounded: true,
    // CREDENTIAL_BODY_LIMIT_BYTES = 16 KiB (integration/application/credential-route.js)
    mirrors: '16 KiB credential body (env-immune 1 MiB)',
  },
  {
    id: 'local-ollama-selection',
    pattern: /^\/api\/integration\/local-ollama\/selection\/?$/,
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    routeBounded: true,
    // route.js BODY_LIMIT_BYTES = 16 * 1024
    mirrors: '16 KiB model selection body (env-immune 1 MiB)',
  },
  {
    id: 'marketing-report',
    pattern: /^\/api\/growth\/external-marketing-reports\/?$/,
    methods: ['POST'],
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    routeBounded: true,
    // marketing-report-wire.js `length > 262144` (REPORT_LIMIT 413)
    mirrors: '262144-byte marketing report (env-immune 1 MiB)',
  },
  {
    id: 'internal-service-calls',
    pattern: /^\/api\/internal\/(?:conversation-runtime\/v[12]|market-intelligence\/v1|scm\/v1)\/[^/]+\/?$/,
    methods: ['POST'],
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    routeBounded: true,
    // conversation-runtime-core.js MAX_BODY_BYTES = 64 KiB; scm-core-facade.js and
    // market-core-facade.js MAX_REQUEST_BODY_BYTES = 16 KiB. Bearer-authenticated services.
    mirrors: '16-64 KiB internal service bodies (env-immune 1 MiB)',
  },
])

function normalizedMethod(method) {
  return typeof method === 'string' ? method.toUpperCase() : ''
}

/** True when `method` is one of the writes the cap applies to. */
export function isRequestBodyLimitedMethod(method) {
  return REQUEST_BODY_LIMIT_METHODS.includes(normalizedMethod(method))
}

/**
 * The default cap. `ZURI_API_MAX_BODY_BYTES` is an integer in
 * [64 KiB, 16 MiB]; anything else (unset, empty, non-numeric, fractional, signed,
 * out of range) falls back to 1 MiB. It never throws.
 */
export function resolveDefaultMaxBodyBytes(env) {
  try {
    const raw = env && typeof env === 'object' ? env[MAX_BODY_BYTES_ENV] : undefined
    if (typeof raw !== 'string' && typeof raw !== 'number') return DEFAULT_MAX_BODY_BYTES
    const text = String(raw).trim()
    if (!/^\d{1,9}$/.test(text)) return DEFAULT_MAX_BODY_BYTES
    const value = Number(text)
    return value >= MIN_CONFIGURED_MAX_BODY_BYTES && value <= MAX_CONFIGURED_MAX_BODY_BYTES
      ? value
      : DEFAULT_MAX_BODY_BYTES
  } catch {
    return DEFAULT_MAX_BODY_BYTES
  }
}

/**
 * @returns {{ maxBytes: number, routeBounded: boolean, entryId: string|null }}
 */
export function resolveRequestBodyLimit({ method, pathname, env } = {}) {
  const verb = normalizedMethod(method)
  if (typeof pathname === 'string') {
    for (const entry of REQUEST_BODY_LIMIT_ROUTES) {
      if (entry.methods && !entry.methods.includes(verb)) continue
      if (entry.pattern.test(pathname)) {
        return { maxBytes: entry.maxBytes, routeBounded: entry.routeBounded === true, entryId: entry.id }
      }
    }
  }
  return { maxBytes: resolveDefaultMaxBodyBytes(env), routeBounded: false, entryId: null }
}

function getHeader(headers, name) {
  if (typeof headers?.get !== 'function') return null
  const value = headers.get(name)
  return value == null ? null : value
}

function formatBytes(bytes) {
  if (bytes >= MIB && bytes % MIB === 0) return `${bytes / MIB} MiB`
  if (bytes >= KIB && bytes % KIB === 0) return `${bytes / KIB} KiB`
  if (bytes >= MIB) return `${(bytes / MIB).toFixed(1)} MiB`
  return `${bytes} ไบต์`
}

function refuse(status, code, message, extra = {}) {
  return { allowed: false, status, code, message, ...extra }
}

/**
 * Judge a write from its headers alone (the body is never read here).
 *
 * - Not a write method, or a bodiless write (no Content-Length, no
 *   Transfer-Encoding, or `Content-Length: 0`): allowed.
 * - Content-Length that is not one plain run of digits (signed, fractional, empty,
 *   or several comma-joined values), or sent together with Transfer-Encoding:
 *   400 REQUEST_BODY_LENGTH_INVALID. A length we cannot trust cannot be capped.
 * - Content-Length over the cap: 413 REQUEST_BODY_TOO_LARGE.
 * - Transfer-Encoding without Content-Length: the size is unknowable from headers.
 *   Allowed only for `routeBounded` routes, which count bytes while streaming and
 *   stop at their own limit; everywhere else 411 REQUEST_BODY_LENGTH_REQUIRED.
 *   Browser fetch/XHR and Node fetch always send Content-Length for string, Blob,
 *   FormData and URLSearchParams bodies; only a ReadableStream body goes chunked.
 */
export function evaluateRequestBodyLimit({ method, pathname, headers, env } = {}) {
  if (!isRequestBodyLimitedMethod(method)) return { allowed: true }

  const limit = resolveRequestBodyLimit({ method, pathname, env })
  const contentLength = getHeader(headers, 'content-length')
  const transferEncoding = getHeader(headers, 'transfer-encoding')

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength) || transferEncoding !== null) {
      return refuse(400, REQUEST_BODY_LIMIT_CODES.lengthInvalid, 'ส่วนหัว Content-Length ของคำขอไม่ถูกต้อง')
    }
    if (BigInt(contentLength) > BigInt(limit.maxBytes)) {
      return refuse(
        413,
        REQUEST_BODY_LIMIT_CODES.tooLarge,
        `ข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด (สูงสุด ${formatBytes(limit.maxBytes)})`,
        { maxBytes: limit.maxBytes },
      )
    }
    return { allowed: true }
  }

  if (transferEncoding !== null) {
    if (limit.routeBounded) return { allowed: true }
    return refuse(411, REQUEST_BODY_LIMIT_CODES.lengthRequired, 'คำขอต้องระบุขนาดข้อมูล (Content-Length)')
  }

  return { allowed: true }
}

/** The JSON envelope the middleware answers with (same shape as CSRF_INVALID / 429). */
export function requestBodyLimitResponseBody(result, requestId) {
  return {
    code: result.code,
    message: result.message,
    requestId,
    retryable: false,
    ...(Number.isSafeInteger(result.maxBytes) ? { maxBytes: result.maxBytes } : {}),
  }
}
