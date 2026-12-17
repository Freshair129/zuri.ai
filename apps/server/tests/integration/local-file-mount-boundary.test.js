// @req FR-045 — every server-side local file operation is refused without the
// bridge, and with it only inside an operator-approved root; the stored mount
// root is re-checked on each use. Managed blobs and external URLs are unchanged.
// @spec SEC-007, ADR-016 D7/D8
// @tested tests/integration/local-file-mount-boundary.test.js
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { makeViewer, makeOperatorViewer } from '../factories/viewer'
import { createPortfolio, createTenant, createBusiness } from '../factories/scope'
import { localFileEnv } from '../factories/local-file-env'
import {
  createManagedFileAsset,
  listLocalWorkspaceMounts,
  listManagedFileAssets,
  relinkFileAsset,
  resolveFileAssetContent,
  upsertLocalWorkspaceMount,
} from '@/modules/project-manager/application/file-asset-service'
import { reconcileLocalFiles, rebuildBusinessFileCache } from '@/modules/project-manager/application/file-reconcile-cache-service'
import { revealFileAsset } from '@/modules/project-manager/application/local-file-reveal-service'
import { exportSnapshot, importSnapshot } from '@/modules/project-manager/application/backup-service'

const BRIDGE_OFF = {}
const loopback = { requestUrl: 'http://127.0.0.1:3100/api/files/x/reveal', origin: 'http://127.0.0.1:3100', intent: 'reveal' }

async function refusalFrom(fn) {
  try {
    await fn()
  } catch (error) {
    return error
  }
  throw new Error('expected the call to be refused, but it resolved')
}

async function exists(target) {
  try { await fs.lstat(target); return true } catch { return false }
}

describe('FR-045 local file mount boundary', () => {
  let fixtureRoot
  let approvedRoot   // the only folder the installation operator approved
  let outsideRoot    // a folder of the server's own, never approved
  let tenant
  let suffix
  let env
  const businessIds = []

  async function scope(label) {
    const business = await createBusiness({ tenantId: tenant.id, name: `MountBoundary ${label} ${suffix}`, code: `BUS-MB-${label}-${suffix}` })
    businessIds.push(business.id)
    return { business, owner: makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id] }) }
  }

  /** A mount row and LOCAL_FILE asset as an earlier release — or a direct database edit — would have left them. */
  async function storedLocalFile(business, rootPath, relativePath, bytes = 'stored') {
    const mount = await prisma.localWorkspaceMount.create({
      data: { tenantId: business.tenantId, businessId: business.id, deviceKey: `stored-${randomUUID()}`, rootPath },
    })
    await fs.mkdir(path.dirname(path.join(rootPath, relativePath)), { recursive: true })
    await fs.writeFile(path.join(rootPath, relativePath), bytes)
    const asset = await prisma.fileAsset.create({ data: {
      code: `FIL-MB-${randomUUID()}`, tenantId: business.tenantId, businessId: business.id,
      storageKind: 'LOCAL_FILE', relativePath, name: path.basename(relativePath), mime: 'text/plain',
      size: Buffer.byteLength(bytes), status: 'ACTIVE',
    } })
    return { mount, asset }
  }

  beforeAll(async () => {
    fixtureRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'zuri-mount-boundary-')))
    approvedRoot = path.join(fixtureRoot, 'data')
    outsideRoot = path.join(fixtureRoot, 'server')
    await fs.mkdir(approvedRoot)
    await fs.mkdir(outsideRoot)
    await fs.writeFile(path.join(outsideRoot, 'server-secret.txt'), 'server-only')
    env = localFileEnv(approvedRoot)
    suffix = randomUUID().slice(0, 8).toUpperCase()
    const portfolio = await createPortfolio({ name: `MountBoundary ${suffix}`, code: `PF-MB-${suffix}` })
    tenant = await createTenant({ portfolioId: portfolio.id, name: `MountBoundary ${suffix}`, code: `TNT-MB-${suffix}` })
  })

  afterAll(async () => {
    await prisma.fileAsset.deleteMany({ where: { businessId: { in: businessIds } } })
    await prisma.localWorkspaceMount.deleteMany({ where: { businessId: { in: businessIds } } })
    if (fixtureRoot && path.resolve(fixtureRoot).startsWith(path.resolve(await fs.realpath(os.tmpdir())))) {
      await fs.rm(fixtureRoot, { recursive: true, force: true })
    }
  })

  describe('bridge off', () => {
    it('refuses mount upsert even for a root the allowlist names, and writes no row', async () => {
      const { business, owner } = await scope('OFF-UPSERT')
      for (const refusingEnv of [BRIDGE_OFF, { ZURI_LOCAL_FILE_MOUNT_ROOTS: approvedRoot }, { ZURI_LOCAL_FILE_BRIDGE: '0', ZURI_LOCAL_FILE_MOUNT_ROOTS: approvedRoot }]) {
        const error = await refusalFrom(() => upsertLocalWorkspaceMount(
          { businessId: business.id, deviceKey: 'device', rootPath: path.join(approvedRoot, 'team') },
          { viewer: owner, env: refusingEnv },
        ))
        expect(error).toMatchObject({ status: 403, code: 'LOCAL_FILE_BRIDGE_DISABLED', message: 'Local file bridge is disabled' })
      }
      expect(await prisma.localWorkspaceMount.count({ where: { businessId: business.id } })).toBe(0)
    })

    it('refuses LOCAL_FILE create, relink, content read, reconcile, cache rebuild and reveal through an existing mount', async () => {
      const { business, owner } = await scope('OFF-USE')
      const mountRoot = path.join(approvedRoot, 'off-use')
      const { mount, asset } = await storedLocalFile(business, mountRoot, 'docs/existing.txt')
      const assetCount = await prisma.fileAsset.count({ where: { businessId: business.id } })
      const disabled = { status: 403, code: 'LOCAL_FILE_BRIDGE_DISABLED' }

      expect(await refusalFrom(() => createManagedFileAsset({
        businessId: business.id, storageKind: 'LOCAL_FILE', mountId: mount.id, relativePath: 'docs/new.txt',
        contentBase64: Buffer.from('new').toString('base64'), name: 'new.txt', mime: 'text/plain', size: 3,
      }, { viewer: owner, env: BRIDGE_OFF }))).toMatchObject(disabled)
      expect(await prisma.fileAsset.count({ where: { businessId: business.id } })).toBe(assetCount)
      expect(await exists(path.join(mountRoot, 'docs', 'new.txt'))).toBe(false)
      expect(await exists(path.join(mountRoot, '.zuri'))).toBe(false)

      expect(await refusalFrom(() => relinkFileAsset(asset.id, { mountId: mount.id, relativePath: 'docs/existing.txt' }, { viewer: owner, env: BRIDGE_OFF })))
        .toMatchObject(disabled)
      expect(await refusalFrom(() => resolveFileAssetContent(asset.id, { visibleBusinessIds: [business.id], env: BRIDGE_OFF })))
        .toMatchObject(disabled)
      expect(await refusalFrom(() => reconcileLocalFiles({ businessId: business.id, mountId: mount.id }, { viewer: owner, env: BRIDGE_OFF })))
        .toMatchObject(disabled)
      expect(await refusalFrom(() => rebuildBusinessFileCache({ businessId: business.id, mountId: mount.id }, { viewer: owner, env: BRIDGE_OFF })))
        .toMatchObject(disabled)
      expect(await exists(path.join(mountRoot, '.zuri'))).toBe(false)
      let launched = false
      expect(await refusalFrom(() => revealFileAsset(asset.id, loopback, { viewer: owner, env: BRIDGE_OFF, launcher: async () => { launched = true } })))
        .toMatchObject(disabled)
      expect(launched).toBe(false)
      expect(await prisma.fileAsset.findUnique({ where: { id: asset.id } })).toMatchObject({ relativePath: 'docs/existing.txt', status: 'ACTIVE' })
    })

    it('still lists mounts and file metadata, and reports the capability as unavailable', async () => {
      const { business } = await scope('OFF-LIST')
      const { mount, asset } = await storedLocalFile(business, path.join(approvedRoot, 'off-list'), 'listed.txt')
      const mounts = await listLocalWorkspaceMounts(business.id, { visibleBusinessIds: [business.id] })
      expect(mounts.map((item) => item.id)).toEqual([mount.id])
      const view = await listManagedFileAssets({ businessId: business.id }, { visibleBusinessIds: [business.id], env: BRIDGE_OFF })
      expect(view.assets.map((item) => item.id)).toContain(asset.id)
      expect(view.localCapability).toEqual({ available: false, reason: 'Local file bridge is disabled' })
    })

    it('leaves MANAGED_BLOB and EXTERNAL_URL create and read unchanged', async () => {
      const { business, owner } = await scope('OFF-BLOB')
      const bytes = Buffer.from('managed blob bytes')
      const blob = await createManagedFileAsset({
        businessId: business.id, storageKind: 'MANAGED_BLOB', blobRef: `test/${randomUUID()}`,
        name: 'blob.bin', mime: 'application/octet-stream', size: bytes.length,
      }, { viewer: owner, env: BRIDGE_OFF })
      expect(blob).toMatchObject({ storageKind: 'MANAGED_BLOB', status: 'ACTIVE' })
      const requested = []
      const objectStoragePort = { get: async (input) => { requested.push(input.ref); return bytes } }
      await expect(resolveFileAssetContent(blob.id, { visibleBusinessIds: [business.id], env: BRIDGE_OFF, objectStoragePort }))
        .resolves.toMatchObject({ content: bytes })
      expect(requested).toEqual([blob.blobRef])

      const external = await createManagedFileAsset({
        businessId: business.id, storageKind: 'EXTERNAL_URL', externalUrl: 'https://example.test/brief.pdf',
        name: 'brief.pdf', mime: 'application/pdf', size: 0,
      }, { viewer: owner, env: BRIDGE_OFF })
      expect(external).toMatchObject({ storageKind: 'EXTERNAL_URL', status: 'ACTIVE' })
    })
  })

  describe('bridge on, allowlist empty or unset', () => {
    it('refuses every mount root and every use of a stored mount', async () => {
      const { business, owner } = await scope('EMPTY')
      const { mount, asset } = await storedLocalFile(business, path.join(approvedRoot, 'empty-allowlist'), 'kept.txt')
      const notApproved = { status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' }
      for (const emptyEnv of [{ ZURI_LOCAL_FILE_BRIDGE: '1' }, localFileEnv(), localFileEnv(' ; ')]) {
        expect(await refusalFrom(() => upsertLocalWorkspaceMount(
          { businessId: business.id, deviceKey: 'device', rootPath: path.join(approvedRoot, 'team') }, { viewer: owner, env: emptyEnv },
        ))).toMatchObject(notApproved)
        expect(await refusalFrom(() => resolveFileAssetContent(asset.id, { visibleBusinessIds: [business.id], env: emptyEnv })))
          .toMatchObject(notApproved)
        expect(await refusalFrom(() => relinkFileAsset(asset.id, { mountId: mount.id, relativePath: 'kept.txt' }, { viewer: owner, env: emptyEnv })))
          .toMatchObject(notApproved)
      }
      expect(await prisma.localWorkspaceMount.count({ where: { businessId: business.id, deviceKey: 'device' } })).toBe(0)
    })
  })

  describe('bridge on, operator allowlist set', () => {
    it('accepts a root inside the approved root and serves a full create, read, relink and reconcile cycle', async () => {
      const { business, owner } = await scope('INSIDE')
      const mountRoot = path.join(approvedRoot, 'team-a')
      const mount = await upsertLocalWorkspaceMount({ businessId: business.id, deviceKey: 'device', rootPath: mountRoot }, { viewer: owner, env })
      expect(mount).toMatchObject({ rootPath: mountRoot, status: 'ACTIVE' })
      // The approved root itself is a valid mount root too.
      await expect(upsertLocalWorkspaceMount({ businessId: business.id, deviceKey: 'device-root', rootPath: approvedRoot }, { viewer: owner, env }))
        .resolves.toMatchObject({ rootPath: approvedRoot })
      await prisma.localWorkspaceMount.deleteMany({ where: { businessId: business.id, deviceKey: 'device-root' } })

      const asset = await createManagedFileAsset({
        businessId: business.id, storageKind: 'LOCAL_FILE', mountId: mount.id, relativePath: 'docs/report.txt',
        contentBase64: Buffer.from('managed').toString('base64'), name: 'report.txt', mime: 'text/plain', size: 7,
      }, { viewer: owner, env })
      expect(asset.status).toBe('ACTIVE')
      await expect(fs.readFile(path.join(mountRoot, 'docs', 'report.txt'), 'utf8')).resolves.toBe('managed')
      await expect(resolveFileAssetContent(asset.id, { visibleBusinessIds: [business.id], env })).resolves.toMatchObject({ content: Buffer.from('managed') })
      await expect(relinkFileAsset(asset.id, { mountId: mount.id, relativePath: 'docs/report.txt' }, { viewer: owner, env }))
        .resolves.toMatchObject({ status: 'ACTIVE' })
      await expect(reconcileLocalFiles({ businessId: business.id, mountId: mount.id }, { viewer: owner, env }))
        .resolves.toMatchObject({ missing: [], untracked: [] })
      await expect(rebuildBusinessFileCache({ businessId: business.id, mountId: mount.id }, { viewer: owner, env }))
        .resolves.toMatchObject({ assetCount: 1 })
    })

    it('refuses roots outside, beside, above or escaping the approved root, and filesystem roots', async () => {
      const { business, owner } = await scope('OUTSIDE')
      const filesystemRoot = path.parse(approvedRoot).root
      const refused = [
        outsideRoot,                                             // another folder of the server
        `${approvedRoot}base`,                                   // sibling sharing the prefix (…/data vs …/database)
        `${approvedRoot}-archive${path.sep}team`,
        fixtureRoot,                                             // the parent
        `${approvedRoot}${path.sep}..${path.sep}server`,         // `..` out of the approved root
        `${approvedRoot}${path.sep}team${path.sep}..${path.sep}..${path.sep}server`,
        `${approvedRoot}/../server`,                             // forward-slash `..`
        filesystemRoot,                                          // `/` or the drive root
        process.platform === 'win32' ? 'C:\\' : '/',
        process.platform === 'win32' ? '/' : 'C:\\',             // the other path flavour's root
      ]
      for (const rootPath of refused) {
        const error = await refusalFrom(() => upsertLocalWorkspaceMount({ businessId: business.id, deviceKey: 'device', rootPath }, { viewer: owner, env }))
        expect(error, rootPath).toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
        expect(error.message, rootPath).not.toContain(fixtureRoot)
      }
      expect(await prisma.localWorkspaceMount.count({ where: { businessId: business.id } })).toBe(0)
    })

    it('accepts a filesystem root only when the operator approved that root itself', async () => {
      const { business, owner } = await scope('FSROOT')
      const filesystemRoot = path.parse(approvedRoot).root
      await expect(upsertLocalWorkspaceMount({ businessId: business.id, deviceKey: 'device', rootPath: filesystemRoot }, { viewer: owner, env: localFileEnv(filesystemRoot) }))
        .resolves.toMatchObject({ rootPath: filesystemRoot })
      await prisma.localWorkspaceMount.deleteMany({ where: { businessId: business.id } })
    })

    it('refuses a root inside the approved root that is a link leading out of it', async () => {
      const { business, owner } = await scope('LINK')
      const link = path.join(approvedRoot, 'link-out')
      // A directory junction needs no privilege on Windows; elsewhere this is a symlink.
      await fs.symlink(outsideRoot, link, 'junction')
      for (const rootPath of [link, path.join(link, 'new-mount')]) {
        const error = await refusalFrom(() => upsertLocalWorkspaceMount({ businessId: business.id, deviceKey: 'device', rootPath }, { viewer: owner, env }))
        expect(error, rootPath).toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
      }
      expect(await exists(path.join(outsideRoot, 'new-mount'))).toBe(false)

      // The same link as an already stored mount row: nothing is read or written through it.
      const mount = await prisma.localWorkspaceMount.create({ data: { tenantId: business.tenantId, businessId: business.id, deviceKey: 'stored-link', rootPath: link } })
      const asset = await prisma.fileAsset.create({ data: {
        code: `FIL-MB-${randomUUID()}`, tenantId: business.tenantId, businessId: business.id, storageKind: 'LOCAL_FILE',
        relativePath: 'server-secret.txt', name: 'server-secret.txt', mime: 'text/plain', size: 11, status: 'ACTIVE',
      } })
      expect(await refusalFrom(() => resolveFileAssetContent(asset.id, { visibleBusinessIds: [business.id], env })))
        .toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
      expect(await refusalFrom(() => createManagedFileAsset({
        businessId: business.id, storageKind: 'LOCAL_FILE', mountId: mount.id, relativePath: 'planted.txt',
        contentBase64: Buffer.from('x').toString('base64'), name: 'planted.txt', mime: 'text/plain', size: 1,
      }, { viewer: owner, env }))).toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
      expect(await refusalFrom(() => reconcileLocalFiles({ businessId: business.id, mountId: mount.id }, { viewer: owner, env })))
        .toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
      expect(await exists(path.join(outsideRoot, 'planted.txt'))).toBe(false)
      expect(await exists(path.join(outsideRoot, '.zuri'))).toBe(false)
    })

    it('does not read, write, relink, scan or reveal through a stored mount row outside the allowlist', async () => {
      const { business, owner } = await scope('STORED')
      const { mount, asset } = await storedLocalFile(business, outsideRoot, 'server-secret.txt', 'server-only')
      const notApproved = { status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' }
      const assetCount = await prisma.fileAsset.count({ where: { businessId: business.id } })

      const read = await refusalFrom(() => resolveFileAssetContent(asset.id, { visibleBusinessIds: [business.id], env }))
      expect(read).toMatchObject(notApproved)
      expect(read.message).not.toContain(fixtureRoot)

      expect(await refusalFrom(() => createManagedFileAsset({
        businessId: business.id, storageKind: 'LOCAL_FILE', mountId: mount.id, relativePath: 'planted.txt',
        contentBase64: Buffer.from('x').toString('base64'), name: 'planted.txt', mime: 'text/plain', size: 1,
      }, { viewer: owner, env }))).toMatchObject(notApproved)
      expect(await prisma.fileAsset.count({ where: { businessId: business.id } })).toBe(assetCount)

      expect(await refusalFrom(() => relinkFileAsset(asset.id, { mountId: mount.id, relativePath: 'server-secret.txt' }, { viewer: owner, env })))
        .toMatchObject(notApproved)
      expect(await refusalFrom(() => reconcileLocalFiles({ businessId: business.id, mountId: mount.id }, { viewer: owner, env })))
        .toMatchObject(notApproved)
      expect(await refusalFrom(() => rebuildBusinessFileCache({ businessId: business.id, mountId: mount.id }, { viewer: owner, env })))
        .toMatchObject(notApproved)
      let launched = false
      expect(await refusalFrom(() => revealFileAsset(asset.id, loopback, { viewer: owner, env, launcher: async () => { launched = true } })))
        .toMatchObject(notApproved)
      expect(launched).toBe(false)

      expect(await fs.readdir(outsideRoot)).toEqual(['server-secret.txt'])
      expect(await prisma.fileAsset.findUnique({ where: { id: asset.id } })).toMatchObject({ relativePath: 'server-secret.txt', status: 'ACTIVE' })
    })

    it('keeps authorization ahead of configuration: a non-owner is refused identically with the bridge on or off', async () => {
      const { business } = await scope('AUTHZ')
      const stranger = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [] })
      for (const anyEnv of [BRIDGE_OFF, env, localFileEnv()]) {
        const error = await refusalFrom(() => upsertLocalWorkspaceMount(
          { businessId: business.id, deviceKey: 'device', rootPath: path.join(approvedRoot, 'team') }, { viewer: stranger, env: anyEnv },
        ))
        expect(error).toMatchObject({ status: 404, message: 'Business not found' })
      }
    })
  })

  describe('binary backup and restore', () => {
    it('exports no content through an unapproved stored mount and refuses to register an unapproved remount', async () => {
      const { business } = await scope('BACKUP')
      const { asset } = await storedLocalFile(business, outsideRoot, 'server-secret.txt', 'server-only')

      for (const refusingEnv of [BRIDGE_OFF, env]) {
        const snapshot = await exportSnapshot({ includeBinaryContent: true, env: refusingEnv })
        const entry = snapshot.fileContentManifest.find((item) => item.fileId === asset.id)
        expect(entry).toMatchObject({ contentIncluded: false })
        expect(entry.contentBase64).toBeUndefined()
        expect(entry.contentError).toMatch(/bridge is disabled|not approved/)
        expect(entry.contentError).not.toContain(fixtureRoot)
      }

      const snapshot = await exportSnapshot()
      const mountsBefore = await prisma.localWorkspaceMount.count()
      const assetsBefore = await prisma.fileAsset.count()
      for (const [refusingEnv, code] of [[BRIDGE_OFF, 'LOCAL_FILE_BRIDGE_DISABLED'], [env, 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED']]) {
        const error = await refusalFrom(() => importSnapshot(snapshot, {
          confirm: true, viewer: makeOperatorViewer(), env: refusingEnv,
          remounts: [{ businessId: business.id, deviceKey: `restore-${randomUUID()}`, rootPath: outsideRoot }],
        }))
        expect(error).toMatchObject({ status: 403, code })
      }
      // Refused before the destructive replace: nothing was deleted or re-created.
      expect(await prisma.localWorkspaceMount.count()).toBe(mountsBefore)
      expect(await prisma.fileAsset.count()).toBe(assetsBefore)
      expect(await fs.readdir(outsideRoot)).toEqual(['server-secret.txt'])
    })
  })
})
