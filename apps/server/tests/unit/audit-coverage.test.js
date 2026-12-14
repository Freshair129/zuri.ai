// @req FR-014 — audit coverage of write routes
// @spec SEC-003, SDD-095
// @tested scripts/audit-coverage.mjs
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  exportedWriteVerbs, importSpecifiers, mentionsAuditWriter,
  classifyAuditCoverage, auditCoverageVerdict, loadAuditCoverageFiles,
} from '../../scripts/audit-coverage.mjs'

const ROOT = path.resolve('/repo/apps/server')
const f = (p) => path.join(ROOT, 'src', ...p.split('/'))

function fixture(files, exemptions = []) {
  const map = new Map(Object.entries(files).map(([k, v]) => [f(k), v]))
  return classifyAuditCoverage({
    root: ROOT, exemptions,
    listFiles: () => [...map.keys()],
    readFile: (p) => map.get(p),
  })
}
const status = (r, p) => r.routes.find((x) => x.path === `src/${p}`)

describe('audit-coverage heuristics', () => {
  it('detects exported write verbs in function, const and named forms', () => {
    expect(exportedWriteVerbs('export async function POST() {}\nexport function GET() {}')).toEqual(['POST'])
    expect(exportedWriteVerbs('export const DELETE = h')).toEqual(['DELETE'])
    expect(exportedWriteVerbs('export { PUT, GET }')).toEqual(['PUT'])
    expect(exportedWriteVerbs('export async function GET() {}')).toEqual([])
  })

  it('reads static, re-export and literal dynamic specifiers', () => {
    const s = "import a from '@/x'\nimport { b } from './y'\nexport * from './z'\nawait import('./w')"
    expect(importSpecifiers(s).sort()).toEqual(['./w', './y', './z', '@/x'])
  })

  it('recognises audit writer tokens', () => {
    expect(mentionsAuditWriter('await recordAudit(tx, {})')).toBe(true)
    expect(mentionsAuditWriter('db.auditEvent.create({})')).toBe(true)
    expect(mentionsAuditWriter('const x = auditEventCreateArgs({})')).toBe(true)
    expect(mentionsAuditWriter('const audited = 1')).toBe(false)
  })
})

describe('classifyAuditCoverage (fixtures)', () => {
  const route = "import { svc } from '@/modules/m/svc'\nexport async function POST() { return svc() }"

  it('audited: service imported by the route writes the audit event', () => {
    const r = fixture({ 'app/api/a/route.js': route, 'modules/m/svc.js': 'export const svc = () => recordAudit(db, {})' })
    expect(status(r, 'app/api/a/route.js')).toMatchObject({ status: 'audited', depth: 1 })
  })

  it('audited: the route file itself writes the audit event', () => {
    const r = fixture({ 'app/api/a/route.js': 'export async function PATCH() { await recordAudit(db, {}) }' })
    expect(status(r, 'app/api/a/route.js')).toMatchObject({ status: 'audited', depth: 0 })
  })

  it('audited at two hops, but not at three', () => {
    const two = fixture({
      'app/api/a/route.js': route,
      'modules/m/svc.js': "import { h } from './h'\nexport const svc = () => h()",
      'modules/m/h.js': 'recordAudit(db, {})',
    })
    expect(status(two, 'app/api/a/route.js')).toMatchObject({ status: 'audited', depth: 2 })
    const three = fixture({
      'app/api/a/route.js': route,
      'modules/m/svc.js': "import { h } from './h'\nexport const svc = () => h()",
      'modules/m/h.js': "import { g } from './g'\nexport const h = g",
      'modules/m/g.js': 'recordAudit(db, {})',
    })
    expect(status(three, 'app/api/a/route.js').status).toBe('unaudited')
  })

  it('unaudited: write route with no audit writer reachable', () => {
    const r = fixture({ 'app/api/a/route.js': route, 'modules/m/svc.js': 'export const svc = () => 1' })
    expect(status(r, 'app/api/a/route.js').status).toBe('unaudited')
    expect(r.totals).toMatchObject({ total: 1, audited: 0, exempt: 0, unaudited: 1 })
  })

  it('guard modules do not count as evidence', () => {
    const r = fixture({
      'app/api/a/route.js': "import { v } from '@/modules/identity/request-viewer'\nexport async function POST() { return v() }",
      'modules/identity/request-viewer.js': 'recordAudit(db, {})',
    })
    expect(status(r, 'app/api/a/route.js').status).toBe('unaudited')
  })

  it('read-only routes are not write routes', () => {
    const r = fixture({ 'app/api/a/route.js': 'export async function GET() {}' })
    expect(r.totals.total).toBe(0)
  })

  it('exempt: listed route is exempt with its reason; stale and reasonless entries are reported', () => {
    const r = fixture({ 'app/api/a/route.js': route }, [
      { path: 'src/app/api/a/route.js', reason: 'Preview only; persists nothing at all.' },
      { path: 'src/app/api/gone/route.js', reason: 'Route was removed long ago.' },
      { path: 'src/app/api/b/route.js', reason: 'x' },
    ])
    expect(status(r, 'app/api/a/route.js')).toMatchObject({ status: 'exempt' })
    expect(r.staleExemptions).toEqual(['src/app/api/gone/route.js', 'src/app/api/b/route.js'])
    expect(r.reasonless).toEqual(['src/app/api/b/route.js'])
  })
})

describe('auditCoverageVerdict (ratchet)', () => {
  const result = (paths) => ({ routes: paths.map((p) => ({ path: p, status: 'unaudited' })), staleExemptions: [], reasonless: [] })

  it('flags a new unaudited route not in the baseline', () => {
    expect(auditCoverageVerdict(result(['a', 'b']), ['a']).introduced).toEqual(['b'])
  })
  it('flags a baseline entry that is no longer unaudited', () => {
    expect(auditCoverageVerdict(result(['a']), ['a', 'b']).repaid).toEqual(['b'])
  })
  it('accepts exactly the baseline', () => {
    const v = auditCoverageVerdict(result(['a']), ['a'])
    expect(v.introduced).toEqual([])
    expect(v.repaid).toEqual([])
    expect(v.remaining).toEqual(['a'])
  })
})

describe('committed audit-coverage state', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  it('matches the committed baseline and exemptions exactly', () => {
    const { exemptions, baseline } = loadAuditCoverageFiles(path.resolve(root, '..', '..', 'docs'))
    const v = auditCoverageVerdict(classifyAuditCoverage({ root, exemptions }), baseline)
    expect(v).toMatchObject({ introduced: [], repaid: [], staleExemptions: [], reasonless: [] })
  })
})
