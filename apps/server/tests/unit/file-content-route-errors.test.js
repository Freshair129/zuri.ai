// @req FR-045 — a failed content read answers with a known refusal or a generic
// error; filesystem paths and storage keys never reach the caller.
// @spec SEC-007
// @tested tests/unit/file-content-route-errors.test.js
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeViewer } from '../factories/viewer'
import { LocalFileAccessError, pathFreeLocalFileError } from '@/modules/project-manager/local-files/mount-policy'
import { LocalPathSecurityError } from '@/modules/project-manager/local-files/path-security'

const mocks = vi.hoisted(() => ({ failure: null }))

vi.mock('@/modules/identity/request-viewer', () => ({ resolveRequestViewer: vi.fn() }))
vi.mock('@/modules/project-manager/application/file-asset-service', () => ({
  resolveFileAssetContent: vi.fn(async () => { throw mocks.failure }),
}))

const { resolveRequestViewer } = await import('@/modules/identity/request-viewer')
const { GET } = await import('@/app/api/files/[id]/content/route')

async function failWith(error) {
  mocks.failure = error
  const response = await GET(new Request('http://localhost/api/files/fa-1/content'), { params: { id: 'fa-1' } })
  const text = await response.text()
  return { status: response.status, text, body: JSON.parse(text) }
}

describe('GET /api/files/[id]/content error responses', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    resolveRequestViewer.mockReset()
    resolveRequestViewer.mockResolvedValue(makeViewer({ visibleBusinessIds: ['b-1'], ownedBusinessIds: ['b-1'] }))
  })

  it('keeps the meaningful 4xx of each known refusal', async () => {
    for (const [message, status] of [
      ['File asset not found', 404],
      ['Active local workspace mount not found', 404],
      ['Business access denied (not visible)', 400],
      ['File asset is MISSING', 400],
      ['File asset is QUARANTINED', 400],
      ['Only active local files and managed blobs expose managed content', 400],
      ['Managed blob reference is missing', 400],
      ['Recovered managed blob content evidence is invalid', 400],
    ]) {
      const r = await failWith(new Error(message))
      expect(r.status, message).toBe(status)
      expect(r.body).toEqual({ error: message })
    }
  })

  it('answers the bridge and allowlist refusals with 403 and no path', async () => {
    const disabled = await failWith(new LocalFileAccessError('LOCAL_FILE_BRIDGE_DISABLED', 'Local file bridge is disabled'))
    expect(disabled).toMatchObject({ status: 403, body: { error: 'Local file bridge is disabled' } })
    const unapproved = await failWith(new LocalFileAccessError('LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED', 'Local file mount root is not approved for this installation'))
    expect(unapproved).toMatchObject({ status: 403, body: { error: 'Local file mount root is not approved for this installation' } })
    const escape = await failWith(new LocalPathSecurityError('final real path escapes mounted root'))
    expect(escape).toMatchObject({ status: 400, body: { error: 'final real path escapes mounted root' } })
  })

  it('reports a file missing on disk as 404 without its location', async () => {
    const raw = Object.assign(new Error("ENOENT: no such file or directory, open 'D:\\zuri-files\\team\\docs\\gone.txt'"), {
      code: 'ENOENT', syscall: 'open', path: 'D:\\zuri-files\\team\\docs\\gone.txt',
    })
    const r = await failWith(pathFreeLocalFileError(raw))
    expect(r).toMatchObject({ status: 404, body: { error: 'Local file not found' } })
    expect(r.text).not.toMatch(/zuri-files|gone\.txt/)
  })

  it('returns a generic 500 for anything unexpected, whatever its message or status says', async () => {
    const unexpected = [
      // A raw filesystem error that reached the route unsanitised.
      Object.assign(new Error("EACCES: permission denied, open '/srv/app/.env'"), { code: 'EACCES', syscall: 'open', path: '/srv/app/.env' }),
      Object.assign(new Error("ENOENT: no such file or directory, open 'C:\\srv\\app\\secrets.json'"), { code: 'ENOENT', path: 'C:\\srv\\app\\secrets.json' }),
      // Wording the shared mapper would otherwise read as a caller error.
      new Error('Access Denied for key tenant-a/business-b/private/object-key'),
      new Error('File asset not found at /srv/app/data/object-key'),
      // A status somebody else chose does not make the text safe to return.
      Object.assign(new Error('bucket internal-bucket-name unreachable at 10.0.0.12'), { status: 503 }),
      Object.assign(new Error('Invalid `prisma.fileAsset.findUnique()` invocation in /srv/app/src/x.js'), { name: 'PrismaClientKnownRequestError', code: 'P1001' }),
      new TypeError("Cannot read properties of undefined (reading 'rootPath')"),
    ]
    for (const error of unexpected) {
      const r = await failWith(error)
      expect(r.status, error.message).toBe(500)
      expect(r.body.code).toBe('INTERNAL_ERROR')
      expect(typeof r.body.requestId).toBe('string')
      expect(r.text).not.toMatch(/srv|\.env|secrets|object-key|internal-bucket|10\.0\.0\.12|rootPath|prisma/i)
    }
  })

  it('answers an unauthenticated request through the shared convention', async () => {
    resolveRequestViewer.mockRejectedValue(Object.assign(new Error('Authentication required'), { status: 401 }))
    const r = await failWith(new Error('unreachable'))
    expect(r).toMatchObject({ status: 401, body: { error: 'Authentication required' } })
  })
})
