// @req FR-045 — local-only, authorized reveal capability with hosted deny-by-default.
// @spec SEC-007, SDD-023, ADR-016 D7/D8
// @tested tests/unit/fr045-reveal.test.js
// @req FR-072 — reveal launches a real OS side effect on the caller's machine,
// so it refuses unless the viewer owns the governing Business, not merely sees it.
// @spec SEC-001, SEC-008, BR-001
// @tested tests/integration/fr072-file-asset-authorization.test.js
import { spawn } from 'node:child_process'
import { buildOsChildEnv } from '@/lib/os-child-env'
import prisma from '@/lib/db'
import { recordAudit } from './audit'
import { resolveContainedPath } from '../local-files/path-security'
import { assertFileAssetWritable } from './project-authorization'
// @req FR-045 — reveal resolves a path under the stored mount root, so it shares
// the bridge flag and operator allowlist every other local file operation uses.
// @spec SEC-007, ADR-016 D7/D8
// @tested tests/unit/local-file-mount-policy.test.js, tests/unit/fr045-reveal.test.js
import { assertLocalFileBridgeEnabled, assertLocalMountRootContained, pathFreeLocalFileError } from '../local-files/mount-policy'
import fsPromises from 'node:fs/promises'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

function validateLocalRequest({ requestUrl, origin, intent }, env) {
  assertLocalFileBridgeEnabled(env)
  if (intent !== 'reveal') throw new Error('Explicit reveal intent is required')
  const request = new URL(requestUrl)
  if (!LOOPBACK.has(request.hostname)) throw new Error('Local file bridge requires loopback')
  if (!origin) throw new Error('Local file bridge requires same-origin request')
  const originUrl = new URL(origin)
  if (originUrl.origin !== request.origin || !LOOPBACK.has(originUrl.hostname)) {
    throw new Error('Local file bridge requires same-origin loopback request')
  }
}

export async function launchExplorer(absolutePath, spawnImpl = spawn) {
  const child = spawnImpl('explorer.exe', ['/select,', absolutePath], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    // Explorer needs the OS to start; it has no use for this server's secrets,
    // and anything the user launches from that window would inherit them too.
    env: buildOsChildEnv(),
  })
  child.unref()
}

export async function revealFileAsset(fileId, requestContext, {
  db = prisma,
  viewer,
  env = process.env,
  launcher = launchExplorer,
  realpath = fsPromises.realpath,
} = {}) {
  validateLocalRequest(requestContext, env)
  const asset = await db.fileAsset.findUnique({ where: { id: fileId } })
  if (!asset || asset.deletedAt) throw new Error('File asset not found')
  assertFileAssetWritable(viewer, asset)
  if (asset.storageKind !== 'LOCAL_FILE' || !asset.relativePath) throw new Error('File asset is not a local file')
  if (asset.status !== 'ACTIVE') throw new Error(`File asset is ${asset.status}`)
  const mount = await db.localWorkspaceMount.findFirst({ where: { businessId: asset.businessId, status: 'ACTIVE' }, orderBy: { updatedAt: 'desc' } })
  if (!mount) throw new Error('Active local workspace mount not found')
  let target
  try {
    await assertLocalMountRootContained(mount.rootPath, { env, realpath })
    target = await resolveContainedPath({ mountRoot: mount.rootPath, relativePath: asset.relativePath, realpath })
  } catch (error) {
    throw pathFreeLocalFileError(error)
  }
  await launcher(target.absolutePath)
  await recordAudit(db, { entityType: 'FILE_ASSET', entityId: asset.id, action: 'REVEALED', payload: { businessId: asset.businessId } })
  return { revealed: true, fileId: asset.id }
}
