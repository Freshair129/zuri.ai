// @req FR-045, FR-284 — explicit reconcile and revisioned disposable cache over canonical SQLite metadata.
// @spec SDD-023, SDD-113, BR-010, SEC-007, ADR-016 D5/D6
// @tested tests/unit/fr045-reconcile-cache.test.js
// @req FR-072 — reconcile and cache-rebuild refuse the write unless the viewer
// owns the governing Business.
// @spec SEC-001, SEC-008, BR-001
// @tested tests/integration/fr072-file-asset-authorization.test.js
import fsPromises from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { recordAudit } from './audit'
import { buildBusinessFileManagerReadModel } from './file-manager-read-model'
import { createLocalFilesystemPort } from '../local-files/filesystem-port'
import { normalizeClientRelativePath, normalizeMountRoot, pathFlavorForRoot, resolveContainedPath, resolveLexicalContainedPath } from '../local-files/path-security'
import { assertBusinessWritable } from './project-authorization'
// @req FR-045 — scan, reconcile and cache rebuild walk or write the server's own
// filesystem, so each re-checks the stored mount root against the bridge flag
// and the operator allowlist before any IO.
// @spec SEC-007, ADR-016 D7/D8
// @tested tests/unit/local-file-mount-policy.test.js, tests/integration/local-file-mount-boundary.test.js
import {
  assertLocalMountRootApproved,
  assertLocalMountRootContained,
  pathFreeLocalFileError,
} from '../local-files/mount-policy'

async function activeMount(db, mountId, businessId) {
  const mount = await db.localWorkspaceMount.findUnique({ where: { id: mountId } })
  if (!mount || mount.businessId !== businessId || mount.status !== 'ACTIVE') throw new Error('Active local workspace mount not found')
  return mount
}

export async function scanLocalFiles(mountRoot, { fs = fsPromises, env = process.env } = {}) {
  await assertLocalMountRootContained(mountRoot, { env, realpath: fs.realpath })
  const found = []
  const walk = async (absoluteDir, relativeDir = '') => {
    const entries = await fs.readdir(absoluteDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!relativeDir && entry.name === '.zuri') continue
      if (entry.isSymbolicLink?.()) continue
      const relative = normalizeClientRelativePath(relativeDir ? `${relativeDir}/${entry.name}` : entry.name)
      if (entry.isDirectory()) {
        const contained = await resolveContainedPath({ mountRoot, relativePath: relative, realpath: fs.realpath })
        await walk(contained.absolutePath, relative)
      } else if (entry.isFile()) {
        await resolveContainedPath({ mountRoot, relativePath: relative, realpath: fs.realpath })
        found.push(relative)
      }
    }
  }
  await walk(normalizeMountRoot(mountRoot))
  return found.sort((a, b) => a.localeCompare(b))
}

export async function reconcileLocalFiles({ businessId, mountId, confirm = false }, {
  db = prisma,
  viewer,
  env = process.env,
  scan = (mountRoot) => scanLocalFiles(mountRoot, { env }),
} = {}) {
  await assertBusinessWritable(viewer, businessId, { db })
  const mount = await activeMount(db, mountId, businessId)
  assertLocalMountRootApproved(mount.rootPath, { env })
  const assets = await db.fileAsset.findMany({ where: { businessId, storageKind: 'LOCAL_FILE', deletedAt: null } })
  let observed
  try {
    observed = await scan(mount.rootPath)
  } catch (error) {
    throw pathFreeLocalFileError(error)
  }
  const foldCase = pathFlavorForRoot(mount.rootPath) === 'windows'
  const pathKey = (value) => {
    const normalized = normalizeClientRelativePath(value)
    return foldCase ? normalized.toLocaleLowerCase('en-US') : normalized
  }
  const observedByKey = new Map(observed.map((item) => [pathKey(item), item]))
  const trackedByKey = new Map(assets.filter((asset) => asset.relativePath).map((asset) => [pathKey(asset.relativePath), asset]))
  const missing = assets.filter((asset) => asset.relativePath && !observedByKey.has(pathKey(asset.relativePath)) && asset.status !== 'MISSING').map((asset) => asset.id)
  const restored = assets.filter((asset) => asset.relativePath && observedByKey.has(pathKey(asset.relativePath)) && asset.status === 'MISSING').map((asset) => asset.id)
  const untracked = observed.filter((relative) => !trackedByKey.has(pathKey(relative)))
  const result = { confirmed: false, businessId, mountId, missing, restored, untracked }
  if (!confirm) return result

  await db.$transaction(async (tx) => {
    if (missing.length) await tx.fileAsset.updateMany({ where: { id: { in: missing } }, data: { status: 'MISSING', version: { increment: 1 } } })
    if (restored.length) await tx.fileAsset.updateMany({ where: { id: { in: restored } }, data: { status: 'ACTIVE', version: { increment: 1 } } })
    await recordAudit(tx, { entityType: 'FILE_RECONCILE', entityId: mountId, action: 'RECONCILED', payload: { businessId, missing, restored, untracked } })
  })
  return { ...result, confirmed: true }
}

export async function rebuildBusinessFileCache({ businessId, mountId }, {
  db = prisma,
  viewer,
  env = process.env,
  filesystemPort = createLocalFilesystemPort({ env }),
} = {}) {
  await assertBusinessWritable(viewer, businessId, { db })
  const mount = await activeMount(db, mountId, businessId)
  assertLocalMountRootApproved(mount.rootPath, { env })
  const [projects, assets] = await Promise.all([
    db.project.findMany({ where: { businessId, deletedAt: null }, select: { id: true, code: true, name: true, businessId: true, deletedAt: true } }),
    db.fileAsset.findMany({ where: { businessId, deletedAt: null }, orderBy: { code: 'asc' } }),
  ])
  const readModel = buildBusinessFileManagerReadModel({ businessId, visibleBusinessIds: viewer.visibleBusinessIds, projects, assets, localCapability: { available: false, reason: 'Cache projection' } })
  const canonicalJson = JSON.stringify(readModel)
  const sourceRevision = createHash('sha256').update(canonicalJson).digest('hex')
  const payload = Buffer.from(JSON.stringify({ sourceRevision, generatedAt: new Date().toISOString(), readModel }, null, 2))
  const relativePath = '.zuri/cache/business-overview/files.json'
  const stagingRoot = resolveLexicalContainedPath({ mountRoot: mount.rootPath, relativePath: '.zuri/temp' }).absolutePath
  const stagingName = `cache-${randomUUID()}.tmp`
  try {
    await filesystemPort.stageWrite({ mountRoot: mount.rootPath, stagingRoot, stagingName, content: payload })
    await filesystemPort.promote({ mountRoot: mount.rootPath, stagingRoot, stagingName, relativePath })
  } catch (error) {
    throw pathFreeLocalFileError(error)
  }
  await recordAudit(db, { entityType: 'FILE_CACHE', entityId: businessId, action: 'REBUILT', payload: { sourceRevision, assetCount: readModel.assets.length } })
  return { businessId, mountId, sourceRevision, assetCount: readModel.assets.length, relativePath }
}
