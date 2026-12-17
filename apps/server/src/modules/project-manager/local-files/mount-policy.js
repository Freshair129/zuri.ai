// @req FR-045 — the server touches its own filesystem through a mount only when
//   the local file bridge is explicitly enabled and the mount root lies inside a
//   root the installation operator approved.
// @spec SEC-007, SDD-023, ADR-016 D7/D8
// @tested tests/unit/local-file-mount-policy.test.js
//
// A mount root is supplied by a Business owner, and on an installation with
// public signup a Business owner is not a trusted party. Containment relative to
// a root the caller chose is therefore no containment at all: this module is the
// installation-level half of the boundary. It fails closed — no bridge, no
// allowlist, an unreadable entry or a root outside the allowlist all refuse.
import path from 'node:path'
import { LocalPathSecurityError, normalizeMountRoot, pathFlavorForRoot } from './path-security.js'

export const LOCAL_FILE_BRIDGE_ENV = 'ZURI_LOCAL_FILE_BRIDGE'
export const LOCAL_FILE_MOUNT_ROOTS_ENV = 'ZURI_LOCAL_FILE_MOUNT_ROOTS'
/**
 * `;` separates approved roots. `:` cannot: it is part of every Windows drive
 * root (`D:\files`). A root whose own name contains `;` cannot be listed.
 */
export const LOCAL_FILE_MOUNT_ROOTS_DELIMITER = ';'

/** A refusal the caller may read: the message never carries a filesystem path. */
export class LocalFileAccessError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LocalFileAccessError'
    this.code = code
    this.status = 403
  }
}

function bridgeDisabled() {
  return new LocalFileAccessError('LOCAL_FILE_BRIDGE_DISABLED', 'Local file bridge is disabled')
}

function rootNotApproved() {
  return new LocalFileAccessError(
    'LOCAL_FILE_MOUNT_ROOT_NOT_APPROVED',
    'Local file mount root is not approved for this installation',
  )
}

export function localFileBridgeEnabled(env = process.env) {
  return env?.[LOCAL_FILE_BRIDGE_ENV] === '1'
}

export function assertLocalFileBridgeEnabled(env = process.env) {
  if (!localFileBridgeEnabled(env)) throw bridgeDisabled()
}

/**
 * Reads the operator allowlist. An entry that is not a fully qualified Windows
 * or absolute POSIX root grants nothing; it is counted so boot-time validation
 * can name the variable without echoing its value.
 */
export function parseApprovedMountRoots(env = process.env) {
  const raw = env?.[LOCAL_FILE_MOUNT_ROOTS_ENV]
  const approved = []
  let invalidCount = 0
  if (typeof raw !== 'string') return { approved, invalidCount }
  for (const entry of raw.split(LOCAL_FILE_MOUNT_ROOTS_DELIMITER)) {
    const candidate = entry.trim()
    if (candidate === '') continue
    try {
      const root = normalizeMountRoot(candidate)
      approved.push({ root, flavor: pathFlavorForRoot(root) })
    } catch {
      invalidCount += 1
    }
  }
  return { approved, invalidCount }
}

function pathApiFor(flavor) {
  return flavor === 'windows' ? path.win32 : path.posix
}

/**
 * Segment-wise containment in the root's own path flavour. `relative` compares
 * whole segments (so `/data` does not contain `/database`) and, for Windows
 * paths, ignores case and separator style.
 */
function isInside(candidate, root, flavor) {
  const pathApi = pathApiFor(flavor)
  const relative = pathApi.relative(root, candidate)
  if (relative === '') return true
  return !(relative === '..' || relative.startsWith(`..${pathApi.sep}`) || pathApi.isAbsolute(relative))
}

function approvedRootsContaining(mountRoot, env) {
  assertLocalFileBridgeEnabled(env)
  const root = normalizeMountRoot(mountRoot)
  const flavor = pathFlavorForRoot(root)
  const containing = parseApprovedMountRoots(env).approved
    .filter((approved) => approved.flavor === flavor && isInside(root, approved.root, flavor))
  if (containing.length === 0) throw rootNotApproved()
  return { root, flavor, containing }
}

/**
 * Lexical gate, no IO: the bridge is on and the normalised root equals or is
 * inside an approved root of the same path flavour. Returns the normalised root.
 * Use it before any database write; `assertLocalMountRootContained` adds the
 * real-path half wherever the filesystem is about to be touched.
 */
export function assertLocalMountRootApproved(mountRoot, { env = process.env } = {}) {
  return approvedRootsContaining(mountRoot, env).root
}

/**
 * The real location of a path that may not exist yet: the real path of its
 * nearest existing ancestor plus the remaining, not-yet-created segments.
 * `null` when nothing along the path exists, so there is nothing to resolve.
 */
async function realLocation(target, flavor, realpath) {
  const pathApi = pathApiFor(flavor)
  let ancestor = target
  for (;;) {
    try {
      const realAncestor = await realpath(ancestor)
      const remainder = pathApi.relative(ancestor, target)
      return remainder === '' ? realAncestor : pathApi.join(realAncestor, remainder)
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error
      const parent = pathApi.dirname(ancestor)
      if (parent === ancestor) return null
      ancestor = parent
    }
  }
}

/**
 * Full gate for anything about to read or write: the lexical check above, then
 * the same containment on resolved paths, so a symlink or junction sitting
 * inside an approved root cannot carry a mount out of it. A mount that does not
 * exist yet is judged by its nearest existing ancestor.
 */
export async function assertLocalMountRootContained(mountRoot, { env = process.env, realpath } = {}) {
  if (typeof realpath !== 'function') throw new LocalPathSecurityError('realpath capability is required')
  const { root, flavor, containing } = approvedRootsContaining(mountRoot, env)
  const realRoot = await realLocation(root, flavor, realpath)
  // Nothing on the way to this root exists, so no link can redirect it; the
  // lexical verdict stands and the IO that follows fails on its own.
  if (realRoot === null) return root
  for (const approved of containing) {
    const realApproved = await realLocation(approved.root, flavor, realpath)
    if (realApproved !== null && isInside(realRoot, realApproved, flavor)) return root
  }
  throw rootNotApproved()
}

/**
 * Node filesystem errors name the absolute path they failed on. Callers that
 * surface a failure replace it with this path-free equivalent; the original
 * `code` is kept so retry/cleanup logic can still branch on it.
 */
export function pathFreeLocalFileError(error) {
  if (error instanceof LocalFileAccessError || error instanceof LocalPathSecurityError) return error
  const systemError = typeof error?.code === 'string' && /^E[A-Z0-9]+$/.test(error.code)
  if (!systemError && !error?.syscall && typeof error?.path !== 'string') return error
  const missing = error?.code === 'ENOENT' || error?.code === 'ENOTDIR'
  const clean = new Error(missing ? 'Local file not found' : 'Local file operation failed')
  clean.name = 'LocalFilesystemError'
  if (typeof error?.code === 'string') clean.code = error.code
  if (missing) clean.status = 404
  return clean
}
