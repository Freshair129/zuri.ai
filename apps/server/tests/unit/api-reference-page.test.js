import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// @req FR-019 — the readable API reference renders the generated document, with
// the same access rule as /api/docs, escaped output and no external assets.
// @spec SEC-006
// @tested tests/unit/api-reference-page.test.js

const resolveRequestViewer = vi.hoisted(() => vi.fn())
vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer }))

import { GET as getReference } from '@/app/api/docs/reference/route'
import { buildOpenApiDocument } from '@/modules/project-manager/api-docs/openapi'
import { escapeHtml, renderApiReferenceHtml, schemaRows, documentCoverage } from '@/modules/project-manager/api-docs/reference-html'

const authRequired = Object.assign(new Error('AUTH_REQUIRED'), { status: 401 })
const doc = buildOpenApiDocument({ serverUrl: 'http://localhost:3100' })

describe('GET /api/docs/reference', () => {
  beforeEach(() => resolveRequestViewer.mockReset())
  afterEach(() => vi.restoreAllMocks())

  it('is public on exact loopback hosts and serves HTML', async () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      const response = await getReference(new Request(`http://${host}/api/docs/reference`))
      expect(response.status, host).toBe(200)
      expect(response.headers.get('content-type')).toContain('text/html')
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
    expect(resolveRequestViewer).not.toHaveBeenCalled()
  })

  it('requires the trusted viewer outside loopback, exactly like /api/docs', async () => {
    resolveRequestViewer.mockRejectedValue(authRequired)
    const outsideRequest = new Request('https://docs.example.test/api/docs/reference')
    const response = await getReference(outsideRequest)
    expect(response.status).toBe(401)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(resolveRequestViewer).toHaveBeenCalledWith(outsideRequest)
  })

  it('serves an authenticated non-loopback request, in Thai on request', async () => {
    resolveRequestViewer.mockResolvedValue({ principal: { id: 'p1' } })
    const response = await getReference(new Request('https://docs.example.test/api/docs/reference?lang=th'))
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('<html lang="th">')
    expect(html).toContain('เอกสารอ้างอิง Zuri API')
    expect(html).toContain('สมัครสมาชิกและเริ่มเซสชัน')
  })
})

describe('renderApiReferenceHtml', () => {
  const html = renderApiReferenceHtml(doc)

  it('has no script, no external asset and no remote link', () => {
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/(?:src|href)="https?:\/\//i)
    expect(html).not.toMatch(/@import|url\(/i)
  })

  it('documents the customer surface with fields, enums, examples and the 500 body', () => {
    expect(html).toContain('/api/auth/signup')
    expect(html).toContain('/api/projects')
    expect(html).toContain('workspaceId')
    expect(html).toContain('&quot;PLANNED&quot; | &quot;ACTIVE&quot;')
    expect(html).toContain('INTERNAL_ERROR')
    expect(html).toContain('requestId')
    expect(html).toContain('X-Request-ID')
  })

  it('reports the same coverage the document computes', () => {
    const coverage = documentCoverage(doc)
    expect(html).toContain(`${coverage.documentedOperations}/${coverage.operations}`)
    expect(coverage.documentedOperations).toBeGreaterThan(63)
  })

  it('escapes document text instead of injecting it', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">&\'')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;')
    const hostile = JSON.parse(JSON.stringify(doc))
    hostile.paths['/api/projects'].get.description = '<script>alert(1)</script>'
    hostile.paths['/api/projects'].get.summary = '"><img src=x onerror=alert(1)>'
    const out = renderApiReferenceHtml(hostile)
    expect(out).not.toContain('<script>alert(1)')
    expect(out).not.toContain('<img src=x')
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('flattens a $ref schema into dotted rows with required flags', () => {
    const rows = schemaRows({ $ref: '#/components/schemas/ExternalRef' }, doc)
    expect(rows.find((row) => row.name === 'system')?.required).toBe(true)
  })

  it('links the other language and the JSON document', () => {
    expect(html).toContain('href="?lang=th"')
    expect(html).toContain('href="/api/docs"')
  })
})
