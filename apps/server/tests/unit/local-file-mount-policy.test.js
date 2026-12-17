// @req FR-045 — local filesystem access needs the enabled bridge and a mount
// root inside an operator-approved root, compared in the root's own path flavour.
// @spec SEC-007, ADR-016 D7/D8
// @tested tests/unit/local-file-mount-policy.test.js
import { describe, expect, it, vi } from 'vitest'
import {
  LocalFileAccessError,
  assertLocalFileBridgeEnabled,
  assertLocalMountRootApproved,
  assertLocalMountRootContained,
  localFileBridgeEnabled,
  parseApprovedMountRoots,
  pathFreeLocalFileError,
} from '@/modules/project-manager/local-files/mount-policy'
import { LocalPathSecurityError } from '@/modules/project-manager/local-files/path-security'
import { identityRealpath, localFileEnv } from '../factories/local-file-env'

function refusal(fn) {
  try {
    fn()
  } catch (error) {
    return error
  }
  throw new Error('expected a refusal')
}

describe('local file bridge flag', () => {
  it('is on only for the exact value 1', () => {
    expect(localFileBridgeEnabled({ ZURI_LOCAL_FILE_BRIDGE: '1' })).toBe(true)
    for (const value of [undefined, '', '0', 'true', 'yes', ' 1', 1]) {
      expect(localFileBridgeEnabled({ ZURI_LOCAL_FILE_BRIDGE: value })).toBe(false)
    }
    expect(localFileBridgeEnabled({})).toBe(false)
  })

  it('refuses with a 403 that names no path when the bridge is off', () => {
    const error = refusal(() => assertLocalFileBridgeEnabled({}))
    expect(error).toBeInstanceOf(LocalFileAccessError)
    expect(error).toMatchObject({ status: 403, code: 'LOCAL_FILE_BRIDGE_DISABLED', message: 'Local file bridge is disabled' })
    // An approved root does not stand in for the bridge.
    expect(refusal(() => assertLocalMountRootApproved('/srv/zuri', { env: { ZURI_LOCAL_FILE_MOUNT_ROOTS: '/srv/zuri' } })))
      .toMatchObject({ status: 403, code: 'LOCAL_FILE_BRIDGE_DISABLED' })
  })
})

describe('operator allowlist parsing', () => {
  it('splits on semicolons so Windows drive roots and POSIX roots share one list', () => {
    const { approved, invalidCount } = parseApprovedMountRoots({
      ZURI_LOCAL_FILE_MOUNT_ROOTS: ' D:\\zuri-files ; /srv/zuri-files;;\\\\nas\\share\\zuri ; ',
    })
    expect(invalidCount).toBe(0)
    expect(approved).toEqual([
      { root: 'D:\\zuri-files', flavor: 'windows' },
      { root: '/srv/zuri-files', flavor: 'posix' },
      { root: '\\\\nas\\share\\zuri', flavor: 'windows' },
    ])
  })

  it('grants nothing for an unset, empty or malformed list and counts bad entries', () => {
    expect(parseApprovedMountRoots({})).toEqual({ approved: [], invalidCount: 0 })
    expect(parseApprovedMountRoots({ ZURI_LOCAL_FILE_MOUNT_ROOTS: ' ; ;' })).toEqual({ approved: [], invalidCount: 0 })
    // Relative, drive-relative, device and single-backslash roots are ambiguous.
    const { approved, invalidCount } = parseApprovedMountRoots({
      ZURI_LOCAL_FILE_MOUNT_ROOTS: 'data;C:relative;\\root;\\\\?\\C:\\data;/srv/ok',
    })
    expect(invalidCount).toBe(4)
    expect(approved).toEqual([{ root: '/srv/ok', flavor: 'posix' }])
  })
})

describe('mount root approval (lexical)', () => {
  it('refuses every root when the bridge is on and the allowlist is empty or unset', () => {
    for (const env of [{ ZURI_LOCAL_FILE_BRIDGE: '1' }, localFileEnv(), localFileEnv(' ', ''), localFileEnv('not-absolute')]) {
      for (const root of ['/srv/zuri-files', 'D:\\zuri-files', '/', 'C:\\']) {
        expect(refusal(() => assertLocalMountRootApproved(root, { env })))
          .toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
      }
    }
  })

  it('accepts an approved POSIX root and anything inside it, returning the normalised root', () => {
    const env = localFileEnv('/srv/zuri-files')
    expect(assertLocalMountRootApproved('/srv/zuri-files', { env })).toBe('/srv/zuri-files')
    expect(assertLocalMountRootApproved('/srv/zuri-files/', { env })).toBe('/srv/zuri-files/')
    expect(assertLocalMountRootApproved('/srv/zuri-files/team-a', { env })).toBe('/srv/zuri-files/team-a')
    expect(assertLocalMountRootApproved('/srv/zuri-files/a/../team-b', { env })).toBe('/srv/zuri-files/team-b')
    expect(assertLocalMountRootApproved('/srv//zuri-files/./team-c', { env })).toBe('/srv/zuri-files/team-c')
  })

  it('refuses POSIX roots outside, beside, above or escaping the approved root', () => {
    const env = localFileEnv('/srv/zuri-files')
    for (const root of [
      '/etc',                           // unrelated
      '/srv',                           // parent
      '/',                              // filesystem root
      '/srv/zuri-files-archive',        // sibling sharing the prefix
      '/srv/zuri-filesystem/team',      // sibling sharing the prefix
      '/srv/zuri-files/..',             // `..` to the parent
      '/srv/zuri-files/team/../../other',
      '/srv/zuri-files/../../etc',
      '/SRV/zuri-files',                // POSIX paths are case-sensitive
      '/srv/Zuri-Files/team',
    ]) {
      expect(refusal(() => assertLocalMountRootApproved(root, { env })), root)
        .toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
    }
  })

  it('accepts Windows roots regardless of case and separator style', () => {
    const env = localFileEnv('D:\\Zuri-Files')
    expect(assertLocalMountRootApproved('D:\\Zuri-Files', { env })).toBe('D:\\Zuri-Files')
    expect(assertLocalMountRootApproved('d:\\zuri-files\\Team-A', { env })).toBe('d:\\zuri-files\\Team-A')
    expect(assertLocalMountRootApproved('D:/Zuri-Files/team-b', { env })).toBe('D:\\Zuri-Files\\team-b')
    expect(assertLocalMountRootApproved('D:\\Zuri-Files/mixed\\..\\team-c', { env })).toBe('D:\\Zuri-Files\\team-c')
  })

  it('refuses Windows roots outside, beside, above or escaping the approved root', () => {
    const env = localFileEnv('D:\\zuri-files')
    for (const root of [
      'C:\\zuri-files',                 // other drive
      'C:\\',                           // drive root of another drive
      'D:\\',                           // drive root of the approved drive
      'D:\\zuri',                       // parent-ish prefix
      'D:\\zuri-files-archive',         // sibling sharing the prefix
      'D:\\zuri-filesystem\\team',
      'D:\\zuri-files\\..',
      'D:\\zuri-files\\team\\..\\..\\Windows',
      'D:/zuri-files/../Windows',       // mixed separators with `..`
      'D:\\zuri-files\\..\\zuri-files-archive',
      '\\\\nas\\share\\zuri-files',     // UNC is not the drive
    ]) {
      expect(refusal(() => assertLocalMountRootApproved(root, { env })), root)
        .toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
    }
  })

  it('keeps UNC shares apart from each other and from drives', () => {
    const env = localFileEnv('\\\\nas\\share\\zuri')
    expect(assertLocalMountRootApproved('\\\\NAS\\Share\\zuri\\team', { env })).toBe('\\\\NAS\\Share\\zuri\\team')
    for (const root of ['\\\\nas\\share', '\\\\nas\\share2\\zuri', '\\\\other\\share\\zuri', '\\\\nas\\share\\zuri2', 'C:\\share\\zuri']) {
      expect(refusal(() => assertLocalMountRootApproved(root, { env })), root).toMatchObject({ status: 403 })
    }
  })

  it('never matches a root against an approved root of the other path flavour', () => {
    expect(refusal(() => assertLocalMountRootApproved('C:\\srv\\zuri', { env: localFileEnv('/srv/zuri', '/') })))
      .toMatchObject({ code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
    expect(refusal(() => assertLocalMountRootApproved('/zuri', { env: localFileEnv('C:\\zuri', 'C:\\') })))
      .toMatchObject({ code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
  })

  it('allows a filesystem root only when the operator listed that root itself', () => {
    expect(assertLocalMountRootApproved('/', { env: localFileEnv('/') })).toBe('/')
    expect(assertLocalMountRootApproved('C:\\', { env: localFileEnv('C:\\') })).toBe('C:\\')
    expect(assertLocalMountRootApproved('c:/data', { env: localFileEnv('C:\\') })).toBe('c:\\data')
    expect(refusal(() => assertLocalMountRootApproved('D:\\', { env: localFileEnv('C:\\') }))).toMatchObject({ status: 403 })
  })

  it('reports a malformed mount root as the caller\'s input, not as a missing approval', () => {
    const env = localFileEnv('/srv/zuri-files', 'D:\\zuri-files')
    for (const root of ['relative/path', 'D:relative', '\\root', '\\\\?\\D:\\zuri-files', '/srv/zuri-files/\0x', '', null]) {
      const error = refusal(() => assertLocalMountRootApproved(root, { env }))
      expect(error).toBeInstanceOf(LocalPathSecurityError)
      expect(error.status).toBe(400)
    }
  })

  it('does not put the submitted root or the allowlist in a refusal', () => {
    const env = localFileEnv('/srv/approved-secret-location')
    const error = refusal(() => assertLocalMountRootApproved('/home/tenant/attempt', { env }))
    expect(error.message).toBe('Local file mount root is not approved for this installation')
    expect(JSON.stringify({ ...error, message: error.message })).not.toMatch(/approved-secret-location|tenant|attempt/)
  })
})

describe('mount root containment (real paths)', () => {
  it('requires a realpath capability and still applies the bridge and lexical gates first', async () => {
    await expect(assertLocalMountRootContained('/srv/zuri', { env: localFileEnv('/srv/zuri') })).rejects.toThrow('realpath capability is required')
    const realpath = vi.fn(identityRealpath)
    await expect(assertLocalMountRootContained('/srv/zuri', { env: {}, realpath })).rejects.toMatchObject({ code: 'LOCAL_FILE_BRIDGE_DISABLED' })
    await expect(assertLocalMountRootContained('/etc', { env: localFileEnv('/srv/zuri'), realpath })).rejects.toMatchObject({ code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
    expect(realpath).not.toHaveBeenCalled()
  })

  it('accepts a root whose real location stays inside the approved root', async () => {
    const env = localFileEnv('/srv/zuri-files')
    await expect(assertLocalMountRootContained('/srv/zuri-files/team', { env, realpath: identityRealpath })).resolves.toBe('/srv/zuri-files/team')
    // Both sides resolve through the same relocation (for example /tmp -> /private/tmp).
    const relocated = async (candidate) => `/private${candidate}`
    await expect(assertLocalMountRootContained('/srv/zuri-files/team', { env, realpath: relocated })).resolves.toBe('/srv/zuri-files/team')
  })

  it('refuses a root that is lexically inside but is a link leading out', async () => {
    const env = localFileEnv('/srv/zuri-files')
    const realpath = async (candidate) => candidate === '/srv/zuri-files/link' ? '/etc' : candidate
    await expect(assertLocalMountRootContained('/srv/zuri-files/link', { env, realpath }))
      .rejects.toMatchObject({ status: 403, code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })

    const windowsEnv = localFileEnv('D:\\zuri-files')
    const junction = async (candidate) => candidate.toLowerCase().startsWith('d:\\zuri-files\\junction')
      ? candidate.replace(/^d:\\zuri-files\\junction/i, 'C:\\Windows')
      : candidate
    await expect(assertLocalMountRootContained('D:\\zuri-files\\junction', { env: windowsEnv, realpath: junction }))
      .rejects.toMatchObject({ code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })
  })

  it('judges a mount that does not exist yet by its nearest existing ancestor', async () => {
    const env = localFileEnv('/srv/zuri-files')
    const missing = (code) => Object.assign(new Error(`${code}: no such file or directory, lstat '/srv/secret/location'`), { code })
    // /srv/zuri-files/link exists and points at /etc; the mount below it is new.
    const throughLink = async (candidate) => {
      if (candidate === '/srv/zuri-files/link/new-mount') throw missing('ENOENT')
      return candidate === '/srv/zuri-files/link' ? '/etc' : candidate
    }
    await expect(assertLocalMountRootContained('/srv/zuri-files/link/new-mount', { env, realpath: throughLink }))
      .rejects.toMatchObject({ code: 'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED' })

    // A plain new folder under the approved root is fine.
    const plainNew = async (candidate) => {
      if (candidate.startsWith('/srv/zuri-files/new')) throw missing('ENOENT')
      return candidate
    }
    await expect(assertLocalMountRootContained('/srv/zuri-files/new/team', { env, realpath: plainNew })).resolves.toBe('/srv/zuri-files/new/team')

    // Nothing on the way exists at all: nothing can redirect it, the lexical verdict stands.
    const nothing = async () => { throw missing('ENOENT') }
    await expect(assertLocalMountRootContained('/srv/zuri-files/team', { env, realpath: nothing })).resolves.toBe('/srv/zuri-files/team')
  })
})

describe('path-free filesystem errors', () => {
  it('replaces a Node filesystem error with one that names no path and keeps its code', () => {
    const raw = Object.assign(new Error("ENOENT: no such file or directory, open 'C:\\srv\\app\\.env'"), {
      code: 'ENOENT', syscall: 'open', path: 'C:\\srv\\app\\.env',
    })
    const clean = pathFreeLocalFileError(raw)
    expect(clean).toMatchObject({ name: 'LocalFilesystemError', message: 'Local file not found', code: 'ENOENT', status: 404 })
    expect(JSON.stringify({ ...clean, message: clean.message, stack: clean.stack })).not.toContain('.env')

    const denied = pathFreeLocalFileError(Object.assign(new Error("EACCES: permission denied, open '/etc/shadow'"), { code: 'EACCES', syscall: 'open', path: '/etc/shadow' }))
    expect(denied).toMatchObject({ message: 'Local file operation failed', code: 'EACCES' })
    expect(denied.status).toBeUndefined()
    expect(denied.message).not.toContain('shadow')
  })

  it('leaves deliberate refusals and unrelated errors as they are', () => {
    const access = new LocalFileAccessError('LOCAL_FILE_BRIDGE_DISABLED', 'Local file bridge is disabled')
    const security = new LocalPathSecurityError('relative path must not traverse parent directories')
    const other = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    expect(pathFreeLocalFileError(access)).toBe(access)
    expect(pathFreeLocalFileError(security)).toBe(security)
    expect(pathFreeLocalFileError(other)).toBe(other)
  })
})
