import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_BODY_BYTES,
  MAX_BODY_BYTES_ENV,
  MAX_CONFIGURED_MAX_BODY_BYTES,
  MIN_CONFIGURED_MAX_BODY_BYTES,
  MULTIPART_OVERHEAD_BYTES,
  REQUEST_BODY_LIMIT_CODES,
  REQUEST_BODY_LIMIT_METHODS,
  REQUEST_BODY_LIMIT_ROUTES,
  evaluateRequestBodyLimit,
  isRequestBodyLimitedMethod,
  requestBodyLimitResponseBody,
  resolveDefaultMaxBodyBytes,
  resolveRequestBodyLimit,
} from '@/modules/identity/request-body-limit'

// @req FR-252 — every API write has a body ceiling judged from headers; routes that
//   legitimately take large payloads keep a cap at least as large as their own limit.
// @req FR-224 — a refused write is decided by a pure header check.
// @spec ADR-097, ADR-058
// @tested tests/unit/identity/request-body-limit.test.js

const KIB = 1024
const MIB = 1024 * KIB
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = relative => readFileSync(path.join(serverRoot, relative), 'utf8')

/** Read `a * b * c` / `1_000` style constants straight out of a source file. */
function sourceNumber(relative, pattern) {
  const match = pattern.exec(read(relative))
  if (!match) throw new Error(`${relative}: ${pattern} not found — did the route-side limit move?`)
  return match[1].replace(/_/g, '').split('*').map(part => Number(part.trim())).reduce((a, b) => a * b, 1)
}
const base64Length = raw => 4 * Math.ceil(raw / 3)

function headersOf(init = {}) {
  const headers = new Headers()
  for (const [key, value] of Object.entries(init)) if (value !== undefined) headers.set(key, value)
  return headers
}
function judge({ method = 'POST', pathname = '/api/projects', env = {}, ...headers } = {}) {
  return evaluateRequestBodyLimit({ method, pathname, headers: headersOf(headers), env })
}

describe('request body limit — default cap', () => {
  it('guards exactly the four write methods the Origin check guards', () => {
    expect(REQUEST_BODY_LIMIT_METHODS).toEqual(['POST', 'PUT', 'PATCH', 'DELETE'])
    for (const method of ['post', 'Put', 'PATCH', 'delete']) expect(isRequestBodyLimitedMethod(method)).toBe(true)
    for (const method of ['GET', 'HEAD', 'OPTIONS', '', undefined, null, 5]) expect(isRequestBodyLimitedMethod(method)).toBe(false)
  })

  it('accepts a body of exactly 1 MiB and refuses 1 MiB + 1 on every write method', () => {
    for (const method of REQUEST_BODY_LIMIT_METHODS) {
      expect(judge({ method, 'content-length': String(MIB) })).toEqual({ allowed: true })
      const refused = judge({ method, 'content-length': String(MIB + 1) })
      expect(refused).toMatchObject({
        allowed: false,
        status: 413,
        code: 'REQUEST_BODY_TOO_LARGE',
        maxBytes: MIB,
      })
      expect(refused.message).toMatch(/[฀-๿]/)
    }
  })

  it('answers with the middleware envelope shape', () => {
    const refused = judge({ 'content-length': String(MIB + 1) })
    expect(requestBodyLimitResponseBody(refused, 'req-1')).toEqual({
      code: 'REQUEST_BODY_TOO_LARGE',
      message: refused.message,
      requestId: 'req-1',
      retryable: false,
      maxBytes: MIB,
    })
    const invalid = judge({ 'content-length': 'abc' })
    expect(requestBodyLimitResponseBody(invalid, 'req-2')).toEqual({
      code: 'REQUEST_BODY_LENGTH_INVALID',
      message: invalid.message,
      requestId: 'req-2',
      retryable: false,
    })
  })

  it('refuses a Content-Length far beyond Number.MAX_SAFE_INTEGER as too large, not invalid', () => {
    expect(judge({ 'content-length': '99999999999999999999999999' })).toMatchObject({ allowed: false, status: 413 })
  })

  it('ignores every non-write method whatever the headers say', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(judge({ method, 'content-length': String(1024 * MIB) })).toEqual({ allowed: true })
      expect(judge({ method, 'content-length': 'garbage', 'transfer-encoding': 'chunked' })).toEqual({ allowed: true })
    }
    expect(evaluateRequestBodyLimit({ method: undefined, pathname: '/api/x', headers: headersOf() })).toEqual({ allowed: true })
  })

  it('allows bodiless writes: no length headers, or Content-Length: 0', () => {
    for (const method of REQUEST_BODY_LIMIT_METHODS) {
      expect(judge({ method })).toEqual({ allowed: true })
      expect(judge({ method, 'content-length': '0' })).toEqual({ allowed: true })
    }
  })

  it('tolerates a missing or malformed headers object', () => {
    expect(evaluateRequestBodyLimit({ method: 'POST', pathname: '/api/x' })).toEqual({ allowed: true })
    expect(evaluateRequestBodyLimit({ method: 'POST', pathname: '/api/x', headers: {} })).toEqual({ allowed: true })
    expect(evaluateRequestBodyLimit()).toEqual({ allowed: true })
  })
})

describe('request body limit — malformed lengths', () => {
  it.each([
    ['letters', 'abc'],
    ['negative', '-1'],
    ['positive sign', '+5'],
    ['fractional', '1.5'],
    ['hex', '0x10'],
    ['exponent', '1e3'],
    ['empty', ''],
    ['inner space', '1 2'],
    ['two values', '5, 5'],
    ['two different values', '5, 6'],
  ])('rejects a %s Content-Length with 400 REQUEST_BODY_LENGTH_INVALID', (_label, value) => {
    expect(judge({ 'content-length': value })).toMatchObject({
      allowed: false,
      status: 400,
      code: 'REQUEST_BODY_LENGTH_INVALID',
    })
  })

  it('rejects a repeated Content-Length header (the platform joins repeated values)', () => {
    const headers = new Headers()
    headers.append('content-length', '5')
    headers.append('content-length', '5')
    expect(evaluateRequestBodyLimit({ method: 'POST', pathname: '/api/x', headers }))
      .toMatchObject({ allowed: false, status: 400, code: 'REQUEST_BODY_LENGTH_INVALID' })
  })

  it('rejects Content-Length together with Transfer-Encoding (an ambiguous length) even on streaming routes', () => {
    expect(judge({ 'content-length': '5', 'transfer-encoding': 'chunked' }))
      .toMatchObject({ allowed: false, status: 400, code: 'REQUEST_BODY_LENGTH_INVALID' })
    expect(judge({ pathname: '/api/line-oa/accounts/a1/webhook', 'content-length': '5', 'transfer-encoding': 'chunked' }))
      .toMatchObject({ allowed: false, status: 400, code: 'REQUEST_BODY_LENGTH_INVALID' })
  })

  it('accepts leading zeros as the same number', () => {
    expect(judge({ 'content-length': '0001' })).toEqual({ allowed: true })
    expect(judge({ 'content-length': String(MIB + 1).padStart(12, '0') })).toMatchObject({ status: 413 })
  })
})

describe('request body limit — chunked bodies', () => {
  it('answers 411 for a body whose size headers cannot judge it', () => {
    expect(judge({ 'transfer-encoding': 'chunked' })).toMatchObject({
      allowed: false,
      status: 411,
      code: 'REQUEST_BODY_LENGTH_REQUIRED',
    })
    expect(judge({ method: 'PUT', 'transfer-encoding': 'gzip, chunked' })).toMatchObject({ status: 411 })
    expect(judge({ 'transfer-encoding': 'Chunked' })).toMatchObject({ status: 411 })
  })

  it('lets routes that stream and stop at their own limit accept chunked bodies', () => {
    const streaming = REQUEST_BODY_LIMIT_ROUTES.filter(entry => entry.routeBounded)
    expect(streaming.length).toBeGreaterThan(5)
    for (const sample of [
      '/api/line-oa/accounts/acc-1/webhook',
      '/api/integrations/notion/webhook',
      '/api/businesses/biz-1/office-designs',
      '/api/backup/transfers/preview',
      '/api/files/f-1/recovery-operations/op-1/stage',
      '/api/line-oa/connections/c-1/credential',
      '/api/integration/local-ollama/selection',
      '/api/growth/external-marketing-reports',
      '/api/internal/scm/v1/branch',
    ]) {
      expect(judge({ pathname: sample, 'transfer-encoding': 'chunked' }), sample).toEqual({ allowed: true })
    }
  })

  it('keeps 411 for every route that buffers its body', () => {
    for (const sample of [
      '/api/assets/evidence',
      '/api/import/xlsx',
      '/api/files',
      '/api/knowledge/ingestions',
      '/api/backup/import',
      '/api/mcp',
      '/api/auth/login',
      '/api/projects',
    ]) {
      expect(judge({ pathname: sample, 'transfer-encoding': 'chunked' }), sample).toMatchObject({ status: 411 })
    }
  })

  it('still caps a declared length on streaming routes', () => {
    expect(judge({ pathname: '/api/line-oa/accounts/a/webhook', 'content-length': String(MIB + 1) }))
      .toMatchObject({ status: 413 })
  })
})

describe('request body limit — ZURI_API_MAX_BODY_BYTES', () => {
  it('has the documented bounds', () => {
    expect(MAX_BODY_BYTES_ENV).toBe('ZURI_API_MAX_BODY_BYTES')
    expect(DEFAULT_MAX_BODY_BYTES).toBe(MIB)
    expect(MIN_CONFIGURED_MAX_BODY_BYTES).toBe(64 * KIB)
    expect(MAX_CONFIGURED_MAX_BODY_BYTES).toBe(16 * MIB)
  })

  it.each([
    ['64 KiB (lower bound)', '65536', 65536],
    ['2 MiB', '2097152', 2 * MIB],
    ['16 MiB (upper bound)', '16777216', 16 * MIB],
    ['padded with spaces', '  2097152  ', 2 * MIB],
  ])('accepts %s', (_label, raw, expected) => {
    expect(resolveDefaultMaxBodyBytes({ ZURI_API_MAX_BODY_BYTES: raw })).toBe(expected)
  })

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['blank', '   '],
    ['non-numeric', 'abc'],
    ['unit suffix', '2MiB'],
    ['fractional', '1.5'],
    ['negative', '-1048576'],
    ['signed', '+1048576'],
    ['exponent', '1e6'],
    ['hex', '0x100000'],
    ['zero', '0'],
    ['below the lower bound', '65535'],
    ['above the upper bound', '16777217'],
    ['absurdly long', '9'.repeat(40)],
  ])('falls back to 1 MiB for %s', (_label, raw) => {
    const env = raw === undefined ? {} : { ZURI_API_MAX_BODY_BYTES: raw }
    expect(resolveDefaultMaxBodyBytes(env)).toBe(MIB)
  })

  it('never throws on a hostile env object', () => {
    for (const env of [undefined, null, 'x', 5, [], {}, { ZURI_API_MAX_BODY_BYTES: {} }, { ZURI_API_MAX_BODY_BYTES: null }]) {
      expect(() => resolveDefaultMaxBodyBytes(env)).not.toThrow()
      expect(resolveDefaultMaxBodyBytes(env)).toBe(MIB)
    }
    const throwing = { get ZURI_API_MAX_BODY_BYTES() { throw new Error('boom') } }
    expect(resolveDefaultMaxBodyBytes(throwing)).toBe(MIB)
    expect(resolveDefaultMaxBodyBytes({ ZURI_API_MAX_BODY_BYTES: 262144 })).toBe(262144)
  })

  it('moves the default cap for unlisted routes', () => {
    const env = { ZURI_API_MAX_BODY_BYTES: String(256 * KIB) }
    expect(judge({ env, 'content-length': String(256 * KIB) })).toEqual({ allowed: true })
    expect(judge({ env, 'content-length': String(256 * KIB + 1) })).toMatchObject({ status: 413, maxBytes: 256 * KIB })
    const raised = { ZURI_API_MAX_BODY_BYTES: String(8 * MIB) }
    expect(judge({ env: raised, 'content-length': String(8 * MIB) })).toEqual({ allowed: true })
  })

  it('never moves a table entry, in either direction', () => {
    const lowered = { ZURI_API_MAX_BODY_BYTES: String(64 * KIB) }
    const raised = { ZURI_API_MAX_BODY_BYTES: String(16 * MIB) }
    for (const entry of REQUEST_BODY_LIMIT_ROUTES) {
      const sample = samplePath(entry)
      const method = entry.methods?.[0] ?? 'POST'
      expect(resolveRequestBodyLimit({ method, pathname: sample, env: lowered }).maxBytes, entry.id).toBe(entry.maxBytes)
      expect(resolveRequestBodyLimit({ method, pathname: sample, env: raised }).maxBytes, entry.id).toBe(entry.maxBytes)
    }
  })
})

// A concrete path the entry must match (dynamic segments filled with plain ids).
const SAMPLE_PATHS = Object.freeze({
  'assets-evidence': '/api/assets/evidence',
  'assets-import-xlsx': '/api/assets/import/xlsx',
  'import-xlsx': '/api/import/xlsx',
  'inventory-catalog-intakes-xlsx': '/api/inventory/catalog-intakes/xlsx',
  'procurement-cost-sheets-xlsx': '/api/procurement/cost-sheets/xlsx',
  'files-create': '/api/files',
  'knowledge-ingestions': '/api/knowledge/ingestions',
  'ingest-documents': '/api/ingest/documents',
  'bulk-rows-json': '/api/inventory/catalog-intakes/preview',
  'backup-import': '/api/backup/import',
  'import-pipeline': '/api/import/dry-run',
  mcp: '/api/mcp',
  'line-oa-webhook': '/api/line-oa/accounts/acc-1/webhook',
  'notion-webhook': '/api/integrations/notion/webhook',
  'office-design-package': '/api/businesses/biz-1/office-designs',
  'backup-transfer-preview': '/api/backup/transfers/preview',
  'backup-transfer-json': '/api/backup/transfers/export',
  'file-recovery-stage': '/api/files/f-1/recovery-operations/op-1/stage',
  'file-recovery-json': '/api/files/f-1/recovery-operations',
  'credential-routes': '/api/line-oa/connections',
  'local-ollama-selection': '/api/integration/local-ollama/selection',
  'marketing-report': '/api/growth/external-marketing-reports',
  'internal-service-calls': '/api/internal/conversation-runtime/v2/turn',
})
const samplePath = entry => {
  const sample = SAMPLE_PATHS[entry.id]
  if (!sample) throw new Error(`no sample path for table entry ${entry.id}`)
  return sample
}

describe('request body limit — route table integrity', () => {
  it('is frozen, uniquely identified and documented', () => {
    expect(Object.isFrozen(REQUEST_BODY_LIMIT_ROUTES)).toBe(true)
    const ids = REQUEST_BODY_LIMIT_ROUTES.map(entry => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.sort()).toEqual(Object.keys(SAMPLE_PATHS).sort())
    for (const entry of REQUEST_BODY_LIMIT_ROUTES) {
      expect(entry.pattern, entry.id).toBeInstanceOf(RegExp)
      expect(entry.pattern.source.startsWith('^'), entry.id).toBe(true)
      expect(entry.pattern.source.endsWith('$'), entry.id).toBe(true)
      expect(entry.pattern.global || entry.pattern.sticky, `${entry.id} must be stateless`).toBe(false)
      expect(Number.isSafeInteger(entry.maxBytes) && entry.maxBytes > 0, entry.id).toBe(true)
      expect(entry.maxBytes, `${entry.id} is not below the static default`).toBeGreaterThanOrEqual(DEFAULT_MAX_BODY_BYTES)
      expect(typeof entry.mirrors === 'string' && entry.mirrors.length > 0, entry.id).toBe(true)
      for (const method of entry.methods ?? []) expect(REQUEST_BODY_LIMIT_METHODS, entry.id).toContain(method)
    }
  })

  it('matches each entry to its sample path and keeps the entries from shadowing each other', () => {
    for (const entry of REQUEST_BODY_LIMIT_ROUTES) {
      const sample = samplePath(entry)
      const method = entry.methods?.[0] ?? 'POST'
      expect(resolveRequestBodyLimit({ method, pathname: sample }).entryId, `${method} ${sample}`).toBe(entry.id)
      expect(resolveRequestBodyLimit({ method, pathname: `${sample}/` }).entryId, `${sample}/`).toBe(entry.id)
    }
  })

  it('does not widen sibling or lookalike paths', () => {
    for (const pathname of [
      '/api/files/f-1', // metadata PATCH/DELETE, not the base64 upload
      '/api/files/f-1/content',
      '/api/files/f-1/relink',
      '/api/backup/export',
      '/api/backup/transfers/job-1/package',
      '/api/knowledge/ingestions/run-1/replay',
      '/api/knowledge/sources/s-1',
      '/api/line-oa/accounts/acc-1',
      '/api/line-oa/accounts/acc-1/jobs',
      '/api/assets/evidence/e-1/review',
      '/api/assets/import/template',
      '/api/mcp/extra',
      '/api/ingest/documents/x',
      '/api/projects',
      '/api/auth/login',
      '/api/auth/signup',
      '/api/plugin/auth/authorize',
      '/api/businesses/biz-1/office-designs/assets/' + 'a'.repeat(64),
      '/apix/files',
      '/files',
    ]) {
      const limit = resolveRequestBodyLimit({ method: 'POST', pathname })
      expect(limit, pathname).toEqual({ maxBytes: DEFAULT_MAX_BODY_BYTES, routeBounded: false, entryId: null })
    }
  })

  it('only applies an entry to the methods it names', () => {
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      expect(resolveRequestBodyLimit({ method, pathname: '/api/assets/evidence' }).entryId).toBeNull()
      expect(resolveRequestBodyLimit({ method, pathname: '/api/backup/import' }).entryId).toBeNull()
    }
    expect(resolveRequestBodyLimit({ method: 'post', pathname: '/api/backup/import' }).entryId).toBe('backup-import')
  })

  it('falls back to the default for a missing pathname', () => {
    expect(resolveRequestBodyLimit({ method: 'POST' })).toEqual({ maxBytes: MIB, routeBounded: false, entryId: null })
    expect(resolveRequestBodyLimit()).toEqual({ maxBytes: MIB, routeBounded: false, entryId: null })
  })

  it('judges the exact boundary of every entry: cap is accepted, cap + 1 is refused', () => {
    for (const entry of REQUEST_BODY_LIMIT_ROUTES) {
      const pathname = samplePath(entry)
      const method = entry.methods?.[0] ?? 'POST'
      expect(judge({ method, pathname, 'content-length': String(entry.maxBytes) }), entry.id).toEqual({ allowed: true })
      expect(
        judge({ method, pathname, 'content-length': String(entry.maxBytes + 1) }),
        entry.id,
      ).toMatchObject({ allowed: false, status: 413, code: 'REQUEST_BODY_TOO_LARGE', maxBytes: entry.maxBytes })
    }
  })
})

/**
 * Each row: the route a table entry protects, the file(s) its own limit lives in, and
 * the minimum cap that keeps the route working. The route-side numbers are READ from
 * the route source, so moving a route's limit fails here instead of in production.
 */
const ROUTE_CONTRACTS = [
  {
    id: 'assets-evidence', method: 'POST', route: 'src/app/api/assets/evidence/route.js',
    required: () => sourceNumber('src/app/api/assets/evidence/route.js', /file\.size > ([\d\s*]+)\)/) + MULTIPART_OVERHEAD_BYTES,
  },
  {
    id: 'assets-import-xlsx', method: 'POST', route: 'src/app/api/assets/import/xlsx/route.js',
    required: () => sourceNumber('src/app/api/assets/import/xlsx/route.js', /file\.size > ([\d\s*]+)\)/) + MULTIPART_OVERHEAD_BYTES,
  },
  {
    id: 'import-xlsx', method: 'POST', route: 'src/app/api/import/xlsx/route.js',
    // No route-side limit; held to the sibling assets/import/xlsx ceiling.
    required: () => sourceNumber('src/app/api/assets/import/xlsx/route.js', /file\.size > ([\d\s*]+)\)/) + MULTIPART_OVERHEAD_BYTES,
  },
  {
    id: 'inventory-catalog-intakes-xlsx', method: 'POST', route: 'src/app/api/inventory/catalog-intakes/xlsx/route.js',
    required: () => sourceNumber('src/app/api/inventory/catalog-intakes/xlsx/route.js', /const MAX_BYTES = ([\d\s*]+)/) + MULTIPART_OVERHEAD_BYTES,
  },
  {
    id: 'procurement-cost-sheets-xlsx', method: 'POST', route: 'src/app/api/procurement/cost-sheets/xlsx/route.js',
    required: () => sourceNumber('src/app/api/procurement/cost-sheets/xlsx/route.js', /const MAX_BYTES = ([\d\s*]+)/) + MULTIPART_OVERHEAD_BYTES,
  },
  {
    id: 'files-create', method: 'POST', route: 'src/app/api/files/route.js',
    required: () => base64Length(sourceNumber('src/modules/project-manager/application/managed-blob-recovery-contract.js', /RECOVERY_CONTENT_MAX_BYTES = ([\d\s*]+)/)),
  },
  {
    id: 'knowledge-ingestions', method: 'POST', route: 'src/app/api/knowledge/ingestions/route.js',
    required: () => sourceNumber('src/modules/knowledge/knowledge-admission-service.js', /const MAX_CONTENT_BYTES = ([\d\s*]+)/),
  },
  { id: 'ingest-documents', method: 'POST', route: 'src/app/api/ingest/documents/route.js', required: () => MIB },
  { id: 'bulk-rows-json', method: 'POST', route: 'src/app/api/inventory/catalog-intakes/preview/route.js', required: () => MIB },
  { id: 'bulk-rows-json', method: 'POST', route: 'src/app/api/inventory/catalog-intakes/commit/route.js', required: () => MIB },
  { id: 'bulk-rows-json', method: 'POST', route: 'src/app/api/procurement/cost-sheets/preview/route.js', required: () => MIB },
  { id: 'bulk-rows-json', method: 'POST', route: 'src/app/api/procurement/cost-sheets/commit/route.js', required: () => MIB },
  { id: 'bulk-rows-json', method: 'POST', route: 'src/app/api/assets/import/sheets/route.js', required: () => MIB },
  {
    id: 'backup-import', method: 'POST', route: 'src/app/api/backup/import/route.js',
    required: () => sourceNumber('src/modules/project-manager/application/managed-blob-transfer-profile.js', /maxPackageBytes: ([\d\s*]+)/),
  },
  {
    id: 'import-pipeline', method: 'POST', route: 'src/app/api/import/dry-run/route.js',
    required: () => sourceNumber('src/modules/project-manager/import/plan-delta-service.js', /> ([\d\s*]+)\) throw pipelineError\('PAYLOAD_LIMIT'/),
  },
  {
    id: 'import-pipeline', method: 'POST', route: 'src/app/api/import/bundle/commit/route.js',
    required: () => sourceNumber('src/modules/project-manager/import/bundle/bundle-handoff-service.js', /> ([\d\s*]+)\) throw pipelineError\('PAYLOAD_LIMIT'/),
  },
  { id: 'import-pipeline', method: 'POST', route: 'src/app/api/import/commit/route.js', required: () => MIB },
  { id: 'import-pipeline', method: 'POST', route: 'src/app/api/import/meeting-actions/dry-run/route.js', required: () => MIB },
  {
    // The plan embedded in a JSON-RPC call is capped at 1 MiB by plan-delta-service.
    id: 'mcp', method: 'POST', route: 'src/app/api/mcp/route.js',
    required: () => sourceNumber('src/modules/project-manager/import/plan-delta-service.js', /> ([\d\s*]+)\) throw pipelineError\('PAYLOAD_LIMIT'/),
    strictlyGreater: true,
  },
  {
    id: 'line-oa-webhook', method: 'POST', route: 'src/app/api/line-oa/accounts/[id]/webhook/route.js',
    required: () => sourceNumber('src/app/api/line-oa/accounts/[id]/webhook/route.js', /size > ([\d\s*]+)\)/),
  },
  {
    id: 'notion-webhook', method: 'POST', route: 'src/app/api/integrations/notion/webhook/route.js',
    required: () => sourceNumber('src/modules/integration/application/notion-webhook-service.js', /NOTION_WEBHOOK_BODY_LIMIT_BYTES = ([\d\s*]+)/),
  },
  {
    id: 'office-design-package', method: 'POST', route: 'src/app/api/businesses/[id]/office-designs/route.js',
    required: () => sourceNumber('src/modules/business/office-design/verify.js', /OFFICE_MAX_BYTES=([\d_]+)/),
  },
  {
    id: 'backup-transfer-preview', method: 'POST', route: 'src/app/api/backup/transfers/preview/route.js',
    required: () => sourceNumber('src/modules/project-manager/application/managed-blob-transfer-profile.js', /maxPackageBytes: ([\d\s*]+)/),
  },
  {
    id: 'backup-transfer-json', method: 'POST', route: 'src/app/api/backup/transfers/export/route.js',
    required: () => sourceNumber('src/modules/project-manager/application/managed-blob-transfer-http.js', /const JSON_MAX_BYTES = ([\d\s*]+)/),
  },
  { id: 'backup-transfer-json', method: 'POST', route: 'src/app/api/backup/transfers/[jobId]/confirm/route.js', required: () => 1 },
  { id: 'backup-transfer-json', method: 'POST', route: 'src/app/api/backup/transfers/[jobId]/inspect/route.js', required: () => 1 },
  { id: 'backup-transfer-json', method: 'POST', route: 'src/app/api/backup/transfers/[jobId]/abandon/route.js', required: () => 1 },
  {
    id: 'file-recovery-stage', method: 'POST', route: 'src/app/api/files/[id]/recovery-operations/[operationId]/[action]/route.js',
    required: () => sourceNumber('src/modules/project-manager/application/managed-blob-recovery-contract.js', /RECOVERY_CONTENT_MAX_BYTES = ([\d\s*]+)/)
      + sourceNumber('src/modules/project-manager/application/managed-blob-recovery-contract.js', /RECOVERY_DESCRIPTOR_MAX_BYTES = ([\d\s*]+)/)
      + sourceNumber('src/modules/project-manager/application/managed-blob-recovery-http.js', /RECOVERY_DESCRIPTOR_MAX_BYTES \+ (\d+)\)/),
  },
  {
    id: 'file-recovery-json', method: 'POST', route: 'src/app/api/files/[id]/recovery-operations/route.js',
    required: () => sourceNumber('src/modules/project-manager/application/managed-blob-recovery-contract.js', /RECOVERY_DESCRIPTOR_MAX_BYTES = ([\d\s*]+)/),
  },
  {
    id: 'credential-routes', method: 'POST', route: 'src/app/api/line-oa/connections/route.js',
    required: () => sourceNumber('src/modules/integration/application/credential-route.js', /CREDENTIAL_BODY_LIMIT_BYTES = ([\d\s*]+)/),
  },
  { id: 'credential-routes', method: 'POST', route: 'src/app/api/line-oa/connections/[id]/credential/route.js', required: () => 1 },
  { id: 'credential-routes', method: 'POST', route: 'src/app/api/line-oa/connections/[id]/credential/revoke/route.js', required: () => 1 },
  { id: 'credential-routes', method: 'POST', route: 'src/app/api/line-oa/connections/[id]/credential/validate/route.js', required: () => 1 },
  { id: 'credential-routes', method: 'POST', route: 'src/app/api/integration/model-providers/route.js', required: () => 1 },
  { id: 'credential-routes', method: 'POST', route: 'src/app/api/integration/model-providers/[id]/revoke/route.js', required: () => 1 },
  { id: 'credential-routes', method: 'POST', route: 'src/app/api/integration/model-providers/[id]/validate/route.js', required: () => 1 },
  {
    id: 'local-ollama-selection', method: 'POST', route: 'src/app/api/integration/local-ollama/selection/route.js',
    required: () => sourceNumber('src/app/api/integration/local-ollama/selection/route.js', /BODY_LIMIT_BYTES = ([\d\s*]+)/),
  },
  {
    id: 'marketing-report', method: 'POST', route: 'src/app/api/growth/external-marketing-reports/route.js',
    required: () => sourceNumber('src/modules/marketing/application/marketing-report-wire.js', /length > (\d+)\) \{ await reader\.cancel/),
  },
  {
    id: 'internal-service-calls', method: 'POST', route: 'src/app/api/internal/scm/v1/[operation]/route.js',
    required: () => sourceNumber('src/modules/inventory/application/scm-core-facade.js', /MAX_REQUEST_BODY_BYTES = ([\d\s*]+)/),
  },
  {
    id: 'internal-service-calls', method: 'POST', route: 'src/app/api/internal/market-intelligence/v1/[operation]/route.js',
    required: () => sourceNumber('src/modules/market-intelligence/application/market-core-facade.js', /MAX_REQUEST_BODY_BYTES = ([\d\s*]+)/),
  },
  {
    id: 'internal-service-calls', method: 'POST', route: 'src/app/api/internal/conversation-runtime/v2/[operation]/route.js',
    required: () => sourceNumber('src/modules/line-oa-studio/application/conversation-runtime-core.js', /const MAX_BODY_BYTES = ([\d\s*]+)/),
  },
]

/** Fill dynamic segments of a route-file path with plain ids to get a request path. */
function requestPathOf(routeFile) {
  return routeFile
    .replace(/^src\/app/, '')
    .replace(/\/route\.js$/, '')
    .replace(/\[operation\]/, 'turn')
    .replace(/\[action\]/, 'stage')
    .replace(/\[[^\]]+\]/g, 'id-1')
}

describe('request body limit — every route that enforces or needs a larger limit keeps working', () => {
  it.each(ROUTE_CONTRACTS.map(contract => [contract.id, contract.route, contract]))(
    '%s covers %s',
    (id, routeFile, contract) => {
      expect(existsSync(path.join(serverRoot, routeFile)), `${routeFile} exists`).toBe(true)
      expect(read(routeFile), `${routeFile} exports ${contract.method}`)
        .toMatch(new RegExp(`export\\s+(?:async\\s+function|const)\\s+${contract.method}\\b`))

      const pathname = requestPathOf(routeFile)
      const limit = resolveRequestBodyLimit({ method: contract.method, pathname })
      expect(limit.entryId, `${contract.method} ${pathname}`).toBe(id)

      const required = contract.required()
      if (contract.strictlyGreater) expect(limit.maxBytes).toBeGreaterThan(required)
      else expect(limit.maxBytes).toBeGreaterThanOrEqual(required)

      // A body exactly at the route's own limit is never refused by the middleware.
      expect(judge({ method: contract.method, pathname, 'content-length': String(required) })).toEqual({ allowed: true })
    },
  )

  it('keeps the multipart ceilings tight: route limit + envelope, no more', () => {
    for (const id of ['assets-evidence', 'assets-import-xlsx', 'import-xlsx', 'inventory-catalog-intakes-xlsx', 'procurement-cost-sheets-xlsx']) {
      const entry = REQUEST_BODY_LIMIT_ROUTES.find(candidate => candidate.id === id)
      const contract = ROUTE_CONTRACTS.find(candidate => candidate.id === id)
      expect(entry.maxBytes, id).toBe(contract.required())
    }
  })

  it('treats a route-only handler that is a GET as unlimited by the write cap', () => {
    // These routes serve large bodies on GET; the cap is a request-body control only.
    for (const pathname of [
      '/api/files/f-1/content',
      '/api/businesses/biz-1/office-designs/assets/' + 'b'.repeat(64),
      '/api/backup/transfers/job-1/package',
      '/api/backup/export',
    ]) {
      expect(evaluateRequestBodyLimit({ method: 'GET', pathname, headers: headersOf({ 'content-length': String(500 * MIB) }) })).toEqual({ allowed: true })
    }
  })
})

describe('request body limit — codes', () => {
  it('exposes stable machine codes', () => {
    expect(REQUEST_BODY_LIMIT_CODES).toEqual({
      tooLarge: 'REQUEST_BODY_TOO_LARGE',
      lengthInvalid: 'REQUEST_BODY_LENGTH_INVALID',
      lengthRequired: 'REQUEST_BODY_LENGTH_REQUIRED',
    })
  })
})
