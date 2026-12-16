// @req FR-014 — immutable audit event stream: every write must be attributable
// @spec SEC-003, SDD-095
// @tested tests/unit/audit-coverage.test.js
//
// The rules behind preflight Check 20 (audit-coverage), kept out of
// doc-preflight.mjs for the same reason schema-migration-drift.mjs is: that
// script derives ROOT from its own location and cannot be pointed at a
// fixture. Everything with judgement in it lives here, filesystem-injected.
//
// ## Question
//
// CLAUDE.md says every write goes through a service that records an audit
// event. Coverage is uneven. This check asks, per write route, "can an audit
// writer be reached from this handler?" and ratchets the answer.
//
// ## Heuristic (deliberately simple and explainable)
//
// 1. A route is a *write route* when its route.js exports POST, PUT, PATCH or
//    DELETE (function or const form).
// 2. A route is AUDITED when the route file, or a module it imports directly
//    (MAX_IMPORT_DEPTH hops), mentions an audit writer token
//    (AUDIT_WRITER_TOKENS). Two hops covers the shape CLAUDE.md prescribes (thin
//    route -> http/application service -> the module that audits). Unbounded
//    transitive reachability was measured on 2026-12-14 and marks 270 of 275
//    routes audited, because shared helpers reach an audit writer somewhere,
//    which makes the check say nothing; one hop left 30 routes, 17 of them
//    false positives that delegate to a service. Relative and `@/` imports are followed; the
//    guard modules in TRAVERSAL_STOP (viewer/session resolution) never count,
//    because they authenticate callers and may audit their own events.
//    A route that delegates through three or more hops is a false positive: give it an
//    exemption with the reason, or audit it at the service the route calls.
// 3. A route is EXEMPT when its path is listed, with a one-line reason, in the
//    committed exemption file (docs/.audit-coverage-exemptions.json).
// 4. Otherwise it is UNAUDITED. Today's UNAUDITED set is recorded in
//    docs/.audit-coverage-baseline.json as accepted debt that may only shrink.
//
// ## Known limits (stated so nobody over-trusts a green run)
//
// - Reachability is not execution. A route that imports a service which audits
//   on only some branches is counted AUDITED. This is a false negative we
//   accept; the alternative is dataflow analysis nobody maintains.
// - Dynamic specifiers (`import(variable)`) are not followed.
// - Exemption by path, not by method: an exempt file is exempt for all verbs.
//   Add it only when every verb in the file is exempt for the stated reason.
//
// ## Read-only exemptions
//
// A POST route can be a read (a query body, a façade lookup). If such a route
// happens to import an unrelated module that mentions an audit writer, the
// heuristic would count it AUDITED without it writing anything. Record it
// instead as an exemption with `"readOnly": true` and a reason: it is reported
// as exempt (never audited) and stays exempt even when the heuristic finds
// audit evidence. The marker is not a free pass: the route file itself is
// scanned for obvious write calls (WRITE_CALL_PATTERNS) and a marked route that
// contains one is reported in `readOnlyViolations` (a preflight CRITICAL).
// Limit: only the route file is scanned. A write delegated to a service is not
// detected; that needs review, not a regex. An exemption WITHOUT the marker that
// is now detected as audited is stale: the audit evidence makes it unnecessary.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

export const WRITE_VERBS = ['POST', 'PUT', 'PATCH', 'DELETE']

/** Identifiers whose presence means "this code writes an audit event". */
export const AUDIT_WRITER_TOKENS = [
  /\brecordAudit\w*\b/,
  /\bauditEventCreateArgs\b/,
  /\bauditEvent\.create(Many)?\b/,
  /\bwriteAudit\w*\b/,
  /\brecord\w*Audit\w*\b/,
  /\bappendAudit\w*\b/,
]

/** Modules whose imports are not followed (see header, point 2). */
export const TRAVERSAL_STOP = [
  /(^|\/)request-viewer\.js$/,
  /(^|\/)session-port\.js$/,
  /(^|\/)resolve-viewer\.js$/,
  /(^|\/)_helpers\.js$/,
  /(^|\/)api-write-csrf\.js$/,
  /(^|\/)sot-data-plane-auth\.js$/,
]

/** Obvious persistence calls; used only to police `readOnly` exemptions. */
export const WRITE_CALL_PATTERNS = [
  /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/,
  /\$(executeRaw|executeRawUnsafe)\b/,
  /\$transaction\b/,
  /\b(writeFile|appendFile|unlink|rm)(Sync)?\s*\(/,
]

export function mentionsWriteCall(source) {
  return WRITE_CALL_PATTERNS.some((re) => re.test(source))
}

/** Route file = depth 0; route -> service = 1; service -> helper = 2. */
export const MAX_IMPORT_DEPTH = 2

const SOURCE_EXT = ['.js', '.mjs', '.jsx']

/** Walk a directory for files with an extension; sorted for stable output. */
export function walkFiles(dir, ext) {
  const out = []
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir).sort()) {
    if (['node_modules', '.next', '.git'].includes(entry)) continue
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walkFiles(full, ext))
    else if (full.endsWith(ext)) out.push(full)
  }
  return out
}

/** Which write verbs does this route source export? */
export function exportedWriteVerbs(source) {
  const verbs = []
  for (const verb of WRITE_VERBS) {
    const fn = new RegExp(`export\\s+(async\\s+)?function\\s+${verb}\\b`)
    const cst = new RegExp(`export\\s+(const|let|var)\\s+${verb}\\b`)
    const named = new RegExp(`export\\s*\\{[^}]*\\b${verb}\\b[^}]*\\}`)
    if (fn.test(source) || cst.test(source) || named.test(source)) verbs.push(verb)
  }
  return verbs
}

export function mentionsAuditWriter(source) {
  return AUDIT_WRITER_TOKENS.some((re) => re.test(source))
}

/** Static import / re-export / dynamic-literal specifiers in a source text. */
export function importSpecifiers(source) {
  const specs = new Set()
  const patterns = [
    /\bimport\s+(?:[^'"()]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
    /\bexport\s+[^'"()]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const re of patterns) for (const m of source.matchAll(re)) specs.add(m[1])
  return [...specs]
}

/**
 * Resolve a specifier to a file in `files` (a Set of absolute paths), or null.
 * Only relative and `@/` (= srcDir) specifiers resolve; packages return null.
 */
export function resolveSpecifier(spec, fromFile, srcDir, files) {
  let base
  if (spec.startsWith('@/')) base = path.join(srcDir, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec)
  else return null
  const candidates = [base, ...SOURCE_EXT.map((e) => base + e), ...SOURCE_EXT.map((e) => path.join(base, 'index' + e))]
  return candidates.find((c) => files.has(c)) || null
}

/**
 * Does `routeFile` reach an audit writer? Returns the shortest evidence
 * ({ file where a writer token was found, hops from the route }) or null.
 */
export function findAuditEvidence(routeFile, { srcDir, files, readFile, maxDepth = MAX_IMPORT_DEPTH }) {
  const seen = new Set([routeFile])
  const depth = new Map([[routeFile, 0]])
  const queue = [routeFile]
  while (queue.length) {
    const file = queue.shift()
    const source = readFile(file)
    if (mentionsAuditWriter(source)) return { file, depth: depth.get(file) }
    if (depth.get(file) >= maxDepth) continue
    for (const spec of importSpecifiers(source)) {
      const target = resolveSpecifier(spec, file, srcDir, files)
      if (!target || seen.has(target)) continue
      if (TRAVERSAL_STOP.some((re) => re.test(target.split(path.sep).join('/')))) continue
      seen.add(target)
      depth.set(target, depth.get(file) + 1)
      queue.push(target)
    }
  }
  return null
}

/**
 * Classify every write route under `apiDir`.
 * @param {{root:string, exemptions?:Array<{path:string,reason:string,readOnly?:boolean}>,
 *          readFile?:(f:string)=>string, listFiles?:()=>string[]}} opts
 * @returns {{routes:Array<{path:string,verbs:string[],status:string,evidence?:string,reason?:string}>,
 *            totals:object, staleExemptions:string[], reasonless:string[]}}
 */
export function classifyAuditCoverage({ root, exemptions = [], readFile = (f) => readFileSync(f, 'utf8'), listFiles } = {}) {
  const srcDir = path.join(root, 'src')
  const apiDir = path.join(srcDir, 'app', 'api')
  const all = listFiles ? listFiles() : SOURCE_EXT.flatMap((e) => walkFiles(srcDir, e))
  const files = new Set(all)
  const rel = (f) => path.relative(root, f).split(path.sep).join('/')
  const exempt = new Map(exemptions.map((e) => [e.path, e]))
  const routes = []
  const live = new Set()
  const readOnlyViolations = []
  const redundantExemptions = []
  for (const file of [...files].sort()) {
    if (path.basename(file) !== 'route.js' || !file.startsWith(apiDir + path.sep)) continue
    const verbs = exportedWriteVerbs(readFile(file))
    if (!verbs.length) continue
    const p = rel(file)
    live.add(p)
    if (exempt.has(p)) {
      const e = exempt.get(p)
      const readOnly = e.readOnly === true
      if (readOnly && mentionsWriteCall(readFile(file))) readOnlyViolations.push(p)
      // An unmarked exemption that the heuristic now covers is redundant (stale).
      if (!readOnly && findAuditEvidence(file, { srcDir, files, readFile })) redundantExemptions.push(p)
      routes.push({ path: p, verbs, status: 'exempt', reason: e.reason || '', readOnly })
      continue
    }
    const evidence = findAuditEvidence(file, { srcDir, files, readFile })
    routes.push(evidence
      ? { path: p, verbs, status: 'audited', evidence: rel(evidence.file), depth: evidence.depth }
      : { path: p, verbs, status: 'unaudited' })
  }
  const count = (s) => routes.filter((r) => r.status === s).length
  return {
    routes,
    totals: {
      total: routes.length, audited: count('audited'), exempt: count('exempt'), unaudited: count('unaudited'),
      // Of the audited: reached within the route file or one import (strong) vs two hops (weak).
      auditedWithinOneHop: routes.filter((r) => r.status === 'audited' && r.depth <= 1).length,
      auditedAtTwoHops: routes.filter((r) => r.status === 'audited' && r.depth === 2).length,
    },
    staleExemptions: [...exemptions.map((e) => e.path).filter((p) => !live.has(p)), ...redundantExemptions],
    readOnlyViolations,
    reasonless: exemptions.filter((e) => !e.reason || e.reason.trim().length < 15).map((e) => e.path),
  }
}

/** Ratchet verdict against a baseline list of unaudited route paths. */
export function auditCoverageVerdict(result, baselineRoutes = []) {
  const unaudited = result.routes.filter((r) => r.status === 'unaudited').map((r) => r.path)
  const known = new Set(baselineRoutes)
  return {
    introduced: unaudited.filter((p) => !known.has(p)),
    repaid: baselineRoutes.filter((p) => !unaudited.includes(p)),
    remaining: unaudited.filter((p) => known.has(p)),
    staleExemptions: result.staleExemptions,
    reasonless: result.reasonless,
    readOnlyViolations: result.readOnlyViolations || [],
  }
}

export function loadAuditCoverageFiles(specPackDir) {
  const readJson = (f, fallback) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : fallback)
  return {
    exemptions: readJson(path.join(specPackDir, '.audit-coverage-exemptions.json'), {}).exemptions || [],
    baseline: readJson(path.join(specPackDir, '.audit-coverage-baseline.json'), {}).routes || [],
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
  const { exemptions } = loadAuditCoverageFiles(path.resolve(root, '..', '..', 'docs'))
  const r = classifyAuditCoverage({ root, exemptions })
  const line = (x) => `${x.path} [${x.verbs.join(',')}]${x.evidence ? ' <- ' + x.evidence : ''}`
  console.log(JSON.stringify({
    totals: r.totals,
    unaudited: r.routes.filter((x) => x.status === 'unaudited').map(line),
    twoHops: r.routes.filter((x) => x.depth === 2).map(line),
  }, null, 1))
}
