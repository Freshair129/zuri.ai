// @req FR-045 — tests state the local file bridge and its operator-approved
// roots explicitly instead of inheriting or mutating the process environment.
// @spec SEC-007
// @tested tests/unit/local-file-mount-policy.test.js

/** The environment of an installation whose operator approved exactly `roots`. */
export function localFileEnv(...roots) {
  return { ZURI_LOCAL_FILE_BRIDGE: '1', ZURI_LOCAL_FILE_MOUNT_ROOTS: roots.join(';') }
}

/** `realpath` for mock-database tests: nothing on the way is a link. */
export const identityRealpath = async (candidate) => candidate
