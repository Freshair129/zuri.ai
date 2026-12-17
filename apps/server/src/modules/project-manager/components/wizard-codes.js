// @req FR-017 — the objective wizard derives its project / workstream / item codes here.
// @spec BR-009 — the wizard is an envelope builder; its codes are plan identities, and the
//   import pipeline matches an existing record by code, so a derived code must never be a
//   value that many different names collapse to (ids are keys, AGENTS.md §18).
// @tested tests/unit/wizard-codes.test.js
//
// Pure helpers, no I/O. Latin names keep the readable ASCII slug the wizard always produced.
// A name with no ASCII letters or digits (a Thai-only objective) used to collapse to the
// constant `X`, so every such project, workstream and item shared one code and the second
// project in a Space silently UPDATED the first. Those names now fall back to a short
// per-wizard-session token: it is generated once per session, so the project, workstream
// and item codes of one wizard run stay consistent while two runs never share a code.

/** ASCII slug of `name` (upper-case, dash-separated), or '' when nothing ASCII survives. */
export function asciiSlug(name, maxLen = 18) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .toUpperCase()
    .slice(0, maxLen)
    .replace(/-+$/g, '')
}

/**
 * A short upper-case base-36 token: the tail of the clock plus random digits, so two
 * wizard sessions opened in the same second still differ. `now` / `random` are
 * injectable for tests.
 */
export function newCodeToken({ now = Date.now, random = Math.random } = {}) {
  const time = Math.floor(now()).toString(36).slice(-4).padStart(4, '0')
  const rand = Math.floor(random() * 36 ** 3).toString(36).padStart(3, '0')
  return `${time}${rand}`.toUpperCase()
}

/**
 * One code namespace for one envelope build. `token` is the session token; `salted`
 * additionally appends it to Latin-derived codes (used after the server reported that a
 * generated code already belongs to an existing record).
 *
 * Codes are unique inside the namespace: a repeat gets `-2`, `-3`, … as before.
 */
export function createCodeSpace({ token, salted = false } = {}) {
  if (!token) throw new Error('createCodeSpace requires a session token')
  const used = new Set()
  const unique = (base) => {
    let code = base
    let n = 2
    while (used.has(code)) code = `${base}-${n++}`
    used.add(code)
    return code
  }
  const part = (name, maxLen) => {
    const ascii = asciiSlug(name, maxLen)
    if (!ascii) return token
    return salted ? `${ascii}-${token}` : ascii
  }
  return {
    project: (name) => unique(`PRJ-${part(name, 18)}`),
    workstream: (name) => unique(`WST-${part(name, 18)}`),
    item: (workstreamCode, title) =>
      unique(`${workstreamCode.replace(/^WST-/, 'WI-')}-${asciiSlug(title, 12) || token}`),
  }
}
