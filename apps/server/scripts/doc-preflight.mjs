#!/usr/bin/env node
import { workspacePath, workspaceRoot, canonicalRelative } from './workspace-path.mjs'
// RWANG doc-preflight — mechanical health checks over docs + code.
// Judgment calls (contradictions of meaning) stay with a human/agent review;
// everything here is checkable from the filesystem, so it runs in CI.
//
// Usage: node scripts/doc-preflight.mjs [--strict]
//   --strict  exit 1 on any CRITICAL finding

import { writeFileSync, readdirSync, statSync, existsSync, readFileSync } from 'fs'
import { spawnSync } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'
import { readCanonical } from './canonical-text.mjs'
import { collectDocumentLinks } from './doc-links.mjs'
import { collectDeclared } from './id-anchors.mjs'
import { evaluateIdStability } from './id-stability.mjs'
import { findBrokenEvidence } from './roadmap-evidence.mjs'
import { findUncoveredRequirements } from './roadmap-coverage.mjs'
import { GIT_ARGS, evaluateUntrackedDocs } from './untracked-docs.mjs'
import { evaluateTableIntegrity, scopeFromLedger } from './table-integrity.mjs'
import { evaluateSchemaMigrationDrift } from './schema-migration-drift.mjs'
import { classifyRequirements, assertCapabilityTerminology } from './capability-registry.mjs'
import { generateDomainState } from './domain-state.mjs'
import { parseCanonicalRecord } from './document-registry-format.mjs'
import { isMarketingReportMachineReceiver } from './marketing-report-route-policy.mjs'
import {
  canonicalApprovalSnapshotContexts,
  buildCanonicalGraphEntries,
  canonicalizeDeclaredIdentities,
  loadCanonicalDocumentRegistry,
} from './canonical-document-registry.mjs'
import {
  compareDocumentationInventory,
  parseDirectDirectoryRegister,
  parseDirectRootFileRegister,
  validateDomainSrsView,
} from './document-profile-validation.mjs'
import { collectDocumentClaims, isGeneratedDocumentView, requiresSuccessor } from './doc-identities.mjs'
import { modelSourceFromFrontmatter, readDomainModelSource } from './domain-model-source.mjs'
import { maskExpectedViewerAssertions } from './viewer-fixture-scan.mjs'
import { classifyAuditCoverage, auditCoverageVerdict, loadAuditCoverageFiles } from './audit-coverage.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// Post-flatten: spec pack and module docs are one tree under ROOT/docs.
const SPEC_PACK = workspacePath(ROOT, 'docs')
const REPORT = workspacePath(ROOT, 'docs', '.preflight-report.json')
const GRAPH = workspacePath(ROOT, 'docs', '.doc-graph.json')

// Canonical for the same reason as doc-graph's reader: a CRLF checkout leaves a
// trailing \r on every line-anchored capture, so control-block and link checks
// must not depend on how git materialized the file.
const read = readCanonical
const rel = (p) => canonicalRelative(ROOT, p)
const findings = []
const add = (severity, check, title, details, files = [], action = '') =>
  findings.push({ id: `${severity[0].toUpperCase()}${findings.length + 1}`, severity, check, title, details, files, action })

function walk(dir, ext, out = []) {
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir)) {
    if (['node_modules', '.next', '.git'].includes(e)) continue
    const full = path.join(dir, e)
    if (statSync(full).isDirectory()) walk(full, ext, out)
    else if (full.endsWith(ext)) out.push(full)
  }
  return out
}

// Tombstone guard (ADR-024): the legacy-project mirror once lived at
// docs/v1-inherited/ and may still exist on old checkouts. Never scan it.
const V1_DIR = path.join(SPEC_PACK, 'v1-inherited')
// docs/archive/ is a cold store — frozen records keep their original links and
// are exempt from every live-tree check, like the legacy mirror before it.
const ARCHIVE_DIR = path.join(SPEC_PACK, 'archive')
const labDocs = walk(workspacePath(ROOT, 'docs'), '.md').filter((f) => !f.startsWith(V1_DIR) && !f.startsWith(ARCHIVE_DIR))
const specDocs = []
const allDocs = labDocs
const canonicalIndexPath = path.join(workspaceRoot(ROOT), 'registry/document-registry/index.json')
let canonicalRegistry = { index: { records: [] }, records: [] }
let approvalContexts = new Map()
if (existsSync(canonicalIndexPath)) {
  try {
    canonicalRegistry = loadCanonicalDocumentRegistry(workspaceRoot(ROOT))
    approvalContexts = canonicalApprovalSnapshotContexts(canonicalRegistry, workspaceRoot(ROOT))
  } catch (error) {
    add('critical', 'canonical-record-registry', 'Canonical document registry is invalid', error.message,
      ['registry/document-registry/index.json'], 'Repair the canonical record/index mismatch; compatibility exports are projections')
  }
} else {
  add('critical', 'canonical-record-registry', 'Canonical document registry index is missing', canonicalIndexPath,
    ['registry/document-registry/index.json'], 'Restore the canonical registry index before checking document semantics')
}
const canonicalRecords = canonicalRegistry.index.records
const canonicalRecordItems = canonicalRegistry.records
const canonicalPaths = new Set(canonicalRecords.map(record => record.path))

// Direct-root inventory is intentionally based on the live filesystem. The
// register is a checked reader index, not permission to delete or move entries.
{
  const rootRegisterPath = path.join(SPEC_PACK, 'governance', 'ROOT-FILE-REGISTER.md')
  const directoryRegisterPath = path.join(SPEC_PACK, 'governance', 'DOCS-DIRECTORY-REGISTER.md')
  if (!existsSync(rootRegisterPath) || !existsSync(directoryRegisterPath)) {
    add('critical', 'docs-inventory', 'Documentation filesystem register is missing',
      'Both direct-root and directory registers are required for inventory checks',
      [rel(rootRegisterPath), rel(directoryRegisterPath)], 'Restore the registered inventory documents')
  } else {
    const entries = readdirSync(SPEC_PACK, { withFileTypes: true })
    const generatedRootFiles = [
      '.data-pipeline-map.json',
      '.doc-graph-drift-report.json',
      '.doc-graph.json',
      '.doc-catalog.json',
      '.domain-state.json',
      '.preflight-report.json',
      'DOCUMENT-LINKS.md',
      'DOMAIN-MAP.md',
      'FEATURE-MAP.md',
      'TRACE.md',
    ]
    const inventory = compareDocumentationInventory({
      registeredRootFiles: parseDirectRootFileRegister(read(rootRegisterPath)),
      registeredDirectories: parseDirectDirectoryRegister(read(directoryRegisterPath)),
      actualRootFiles: entries.filter(entry => entry.isFile() || entry.isSymbolicLink()).map(entry => entry.name),
      actualDirectories: entries.filter(entry => entry.isDirectory()).map(entry => entry.name),
      generatedRootFiles,
    })
    for (const file of inventory.unregisteredRootFiles) {
      add('critical', 'docs-inventory', `Unregistered direct file under docs/: ${file}`,
        'The path exists on disk but is absent from the direct-root file register', [`docs/${file}`],
        'Classify and register this exact file; preflight never moves or deletes it')
    }
    for (const file of inventory.missingRootFiles) {
      add('critical', 'docs-inventory', `Registered direct file is missing: ${file}`,
        'The register points to a direct-root file that is absent from the live filesystem', [`docs/${file}`],
        'Restore the file or reconcile its registration with the authorized change')
    }
    for (const directory of inventory.unregisteredDirectories) {
      add('critical', 'docs-inventory', `Unregistered direct directory under docs/: ${directory}`,
        'The directory exists on disk but is absent from the direct-directory register', [`docs/${directory}`],
        'Classify and register this exact directory; preflight never moves or deletes it')
    }
    for (const directory of inventory.missingDirectories) {
      add('critical', 'docs-inventory', `Registered direct directory is missing: ${directory}`,
        'The register points to a direct directory that is absent from the live filesystem', [`docs/${directory}`],
        'Restore the directory or reconcile its registration with the authorized change')
    }
  }
}

// Opt-in source-linked SRS validation. Existing SRS documents without the
// explicit profile marker remain untouched, and missing SRS coverage is not a
// failure because ownership and applicability are not inferred here.
for (const file of allDocs.filter(candidate => path.basename(candidate).toLowerCase() === 'srs.md')) {
  const body = read(file)
  const charterPath = path.join(path.dirname(file), 'CHARTER.md')
  const result = validateDomainSrsView({
    relativePath: rel(file),
    body,
    charterPath: rel(charterPath),
    charterBody: existsSync(charterPath) ? read(charterPath) : '',
    records: canonicalRecordItems,
  })
  for (const issue of result.issues) {
    add('critical', 'domain-srs-profile', issue.message, issue.code, [rel(file), rel(charterPath)].filter(Boolean),
      'Resolve the SRS view against its declared charter and canonical per-ID records')
  }
}

// Read source files even when the persisted graph is stale or missing a new doc.
{
  const generated = new Set(['FEATURE-MAP.md', 'DOMAIN-MAP.md', 'TRACE.md', 'D-traceability.md', 'DOCUMENT-LINKS.md'])
  // Sealed, registry-validated approval copies retain their original metadata
  // as provenance. They do not redeclare live IDs; ordinary cross-reference
  // checks below still validate their links in the original approval context.
  const sources = allDocs.filter(f => !generated.has(path.basename(f))
    && !isGeneratedDocumentView(rel(f)) && !approvalContexts.has(rel(f)))
  try {
    const orientationDocs = ['README.md', 'CLAUDE.md', 'AGENTS.md', 'llms.txt']
      .map(name => path.join(workspaceRoot(ROOT), name)).filter(existsSync)
    assertCapabilityTerminology([...sources, ...orientationDocs].map(f => ({ path: rel(f), body: read(f) })))
    const canonicalGraph = buildCanonicalGraphEntries(canonicalRecordItems)
    classifyRequirements(canonicalGraph.nodes, canonicalGraph.edges)
    if (existsSync(GRAPH)) {
      const graph = JSON.parse(read(GRAPH))
      const nodes = graph.nodes.filter(n => !['feature', 'requirement'].includes(n.type))
      nodes.push(...canonicalGraph.nodes)
      const edges = graph.edges.filter(e => e.type !== 'bundles')
      edges.push(...canonicalGraph.edges)
      classifyRequirements(nodes, edges)
      const fresh = generateDomainState({ root: ROOT, nodes, edges })
      const projected = workspacePath(ROOT, 'docs/.domain-state.json')
      if (!existsSync(projected) || JSON.stringify(JSON.parse(read(projected)).features) !== JSON.stringify(fresh.features)) {
        throw new Error('Readiness projection is stale — run npm run docs:graph')
      }
    }
  } catch (error) {
    add('critical', 'capability-classification', error.message, 'Canonical FEAT membership and standalone FR classification',
      ['registry/document-registry/index.json'], 'Fix the canonical records and regenerate the compatibility projections')
  }
  const saved = existsSync(GRAPH) ? JSON.parse(read(GRAPH)).nodes : []
  const nodes = sources.map(f => {
    const p = rel(f), base = path.basename(f, '.md')
    return saved.find(n => n.path === p) || { id: base === 'CHARTER' && p.startsWith('docs/domains/') ? `domain:${p.split('/')[2]}` : `${base.startsWith('ADR-') ? 'spec' : 'doc'}:${base}`, path: p }
  })
  nodes.push(...saved.filter(n => /^(req|feat):/.test(n.id)))
  const result = collectDocumentLinks(sources.map(f => ({ path: rel(f), body: read(f), nodeId: nodes.find(n => n.path === rel(f))?.id })), nodes)
  for (const f of result.findings) add('critical', 'doc-link-metadata', 'Invalid document link', f.message, [f.path], 'Fix the source metadata or link target and rerun npm run govern')
}

// ---- Check 1: document control blocks ------------------------------------
for (const f of allDocs) {
  const body = read(f)
  if (path.basename(f).startsWith('ADR-')) {
    if (!/\*\*Status:\*\*/.test(body)) add('warning', 'doc-control', 'ADR without a Status line', path.basename(f), [rel(f)], 'Add **Status:** Accepted|Superseded')
    continue
  }
  // Control data may be a markdown table or YAML frontmatter (live documents
  // that a parser reads, like the roadmap, carry frontmatter instead).
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body)?.[1] || ''
  const missing = ['Version', 'Status'].filter(
    (k) => !new RegExp(`\\*\\*${k}\\*\\*`).test(body) && !new RegExp(`^${k.toLowerCase()}:`, 'm').test(frontmatter)
  )
  if (missing.length) {
    // The spec pack (ADRs, PRODUCT, prompts) predates RWANG doc
    // control — authority, not managed, so a missing block there is info. The actively
    // managed module docs (appendices, features, PRD, FEATURE-MAP) still warn.
    const managed =
      f.includes(`${path.sep}appendices${path.sep}`) ||
      f.includes(`${path.sep}features${path.sep}`) ||
      /^(PRD-SDD|FEATURE-MAP|DB-MIGRATION)/.test(path.basename(f))
    add(managed ? 'warning' : 'info', 'doc-control', `Missing control fields: ${missing.join(', ')}`, path.basename(f), [rel(f)],
      managed ? 'Add the document control table' : 'Inherited spec pack — add a control block at its next revision')
  }
}

// ---- Check 2: broken relative links --------------------------------------
const LINK = /\[[^\]]*\]\(([^)#]+?)(?:#[^)]*)?\)/g
for (const f of allDocs) {
  const body = read(f)
  // Frozen evidence retains the approved note's relative-link context.
  const sources = [{ body, base: path.dirname(approvalContexts.has(rel(f))
    ? path.join(workspaceRoot(ROOT), approvalContexts.get(rel(f))) : f) }]
  if (canonicalPaths.has(rel(f))) {
    // The preserved row keeps the original document's relative-link context.
    // Check it there; links authored outside the row use the new file's context.
    const record = parseCanonicalRecord(body)
    sources[0].body = body.replace(/<!-- canonical-row:start -->[\s\S]*?<!-- canonical-row:end -->/, '')
    sources.push({ body: record.row, base: path.dirname(path.join(workspaceRoot(ROOT), record.recordVersion === 1 ? record.sourcePath : rel(f))) })
  }
  for (const source of sources) for (const [, href] of source.body.matchAll(LINK)) {
    if (/^(https?:|mailto:)/.test(href)) continue
    let pathname
    try { pathname = decodeURIComponent(href.split('?')[0]) }
    catch {
      add('warning', 'cross-reference', `Invalid encoded link → ${href}`, `in ${path.basename(f)}`, [rel(f)], 'Correct the URL encoding')
      continue
    }
    const target = path.resolve(source.base, pathname)
    if (!existsSync(target)) {
      add('warning', 'cross-reference', `Broken link → ${href}`, `in ${path.basename(f)}`, [rel(f)], 'Fix the path or remove the link')
    }
  }
}

// ---- Check 3: requirement coverage (from the doc graph) ------------------
if (!existsSync(GRAPH)) {
  add('critical', 'doc-graph', 'No document graph', 'docs/.doc-graph.json is missing', [], 'Run npm run docs:graph')
} else {
  const g = JSON.parse(read(GRAPH))
  const cov = g.stats.coverage
  if (cov.fr_without_code?.length) {
    add('critical', 'requirement-coverage', 'Functional requirements with no code anchor', cov.fr_without_code.join(', '), [], 'Add @req annotations or mark the FR as planned')
  }
  if (cov.fr_without_tests?.length) {
    add('warning', 'requirement-coverage', 'Functional requirements with no test path', cov.fr_without_tests.join(', '), [], 'Add @tested or name the FR inside a test')
  }
  if (g.stats.dangling_edges > 0) {
    add('warning', 'doc-code-symlink', 'Annotations pointing at unknown nodes', `${g.stats.dangling_edges} dangling edge(s)`, [], 'Fix the @req/@tested target')
  }
  // Requirement ids used in code but never declared in canonical per-ID records.
  const declared = new Set(canonicalRecordItems
    .filter(({ record }) => record.family !== 'FEAT')
    .map(({ record }) => record.id))
  const used = new Set()
  for (const n of g.nodes.filter((n) => n.type === 'code_file')) {
    for (const list of Object.values(n.annotations || {})) {
      for (const v of list) if (/^(FR|NFR|BR|SEC|SDD)-\d{3}$/.test(v)) used.add(v)
    }
  }
  const undocumented = [...used].filter((id) => !declared.has(id))
  if (undocumented.length) {
    add('critical', 'requirement-coverage', 'Requirement ids referenced in code but not declared', undocumented.join(', '), [],
      'Create or reconcile the canonical per-ID record at its registry-selected path; compatibility exports are generated')
  }
  // ID sequence gaps per family.
  const byFamily = {}
  for (const id of declared) {
    const [fam, num] = id.split('-')
    ;(byFamily[fam] ||= []).push(Number(num))
  }
  for (const [fam, nums] of Object.entries(byFamily)) {
    const sorted = nums.sort((a, b) => a - b)
    const gaps = []
    for (let i = sorted[0]; i < sorted[sorted.length - 1]; i++) if (!sorted.includes(i)) gaps.push(`${fam}-${String(i).padStart(3, '0')}`)
    if (gaps.length) add('info', 'requirement-coverage', `Gaps in ${fam} numbering`, gaps.join(', '), [], 'Intentional gaps are fine — confirm nothing was lost')
  }

  // Duplicate-id guard. Ids are hand-picked, so two concurrent sessions can both
  // take "the next number" — that is exactly how two ADR-020s were filed on
  // 2026-08-15/16 and someone had to renumber one after the fact. An id claimed
  // by two documents is a CRITICAL: it breaks the key contract (AGENTS.md §18)
  // that every plan, annotation and test relies on.
  {
    const claims = collectDocumentClaims(allDocs.map(rel), canonicalPaths)
    for (const [id, holders] of claims) {
      if (holders.length > 1) {
        add('critical', 'id-uniqueness', `${id} is claimed by ${holders.length} documents`, holders.join(' · '), holders,
          'Ids are immutable keys — the later claimant takes the next free number (AGENTS.md §18)')
      }
    }
  }

  // Generated-view blindness guard. A generated index is only trustworthy if it
  // actually saw its inputs: when the FEATURE-MAP generator's discovery broke, the
  // map regenerated "successfully" with every note link blank, and nothing
  // noticed — generated guarantees consistency with the generator, not with the
  // world. Assert the map cites every feature note that exists on disk.
  {
    const mapPath = path.join(SPEC_PACK, 'FEATURE-MAP.md')
    if (existsSync(mapPath)) {
      const map = read(mapPath)
      const blind = []
      for (const f of allDocs) {
        if (!f.includes(`${path.sep}features${path.sep}`)) continue
        const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(f))?.[1] || ''
        if (!/^feature:\s*\S+/m.test(fm)) continue
        const relPath = rel(f).replace(/^docs\//, '')
        if (!map.includes(relPath)) blind.push(rel(f))
      }
      if (blind.length) {
        add('critical', 'generated-view', `FEATURE-MAP is blind to ${blind.length} feature note(s) that exist on disk`, blind.join(' · '), blind,
          'The generator\'s discovery is broken or the map is stale — fix scripts/doc-graph.mjs and rerun docs:graph')
      }
    }
    // Same assertion for the other generated views: DOMAIN-MAP must cite every
    // domain directory and TRACE must cite every canonical FR.
    const domainMapPath = path.join(SPEC_PACK, 'DOMAIN-MAP.md')
    const domainsDir = path.join(SPEC_PACK, 'domains')
    if (existsSync(domainMapPath) && existsSync(domainsDir)) {
      const dm = read(domainMapPath)
      for (const entry of readdirSync(domainsDir)) {
        if (!statSync(path.join(domainsDir, entry)).isDirectory()) continue
        if (!dm.includes(`## ${entry}`)) {
          add('critical', 'generated-view', `DOMAIN-MAP is blind to domain "${entry}"`, 'the generator did not see a domain that exists on disk', [],
            'Fix scripts/doc-views.mjs discovery and rerun docs:graph')
        }
      }
    }
    const tracePath = path.join(SPEC_PACK, 'TRACE.md')
    if (existsSync(tracePath) && existsSync(GRAPH)) {
      const trace = read(tracePath)
      const g = JSON.parse(read(GRAPH))
      const missing = g.nodes
        .filter((n) => n.type === 'requirement' && n.family === 'FR')
        .map((n) => n.id.slice(4))
        .filter((fid) => !trace.includes(`### ${fid} `))
      if (missing.length) {
        add('critical', 'generated-view', `TRACE is blind to ${missing.length} FR(s)`, missing.join(', '), [],
          'Fix scripts/doc-views.mjs and rerun docs:graph')
      }
    }
  }

  // Module ↔ charter guard. src/modules/ is enumerated from the filesystem — the
  // stale hand-written module list in CLAUDE.md is exactly how two modules ended
  // up in no domain's lane. Every module must be claimed by exactly one charter
  // (charter frontmatter: `modules:`; a charter with no list claims the module
  // matching its folder name).
  {
    const MODULES_DIR = workspacePath(ROOT, 'src', 'modules')
    const DOMAINS_DIR = path.join(SPEC_PACK, 'domains')
    if (existsSync(MODULES_DIR) && existsSync(DOMAINS_DIR)) {
      const moduleClaims = new Map() // module → [domains]
      for (const entry of readdirSync(DOMAINS_DIR)) {
        const charter = path.join(DOMAINS_DIR, entry, 'CHARTER.md')
        if (!existsSync(charter)) continue
        const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(charter))?.[1] || ''
        const listed = (/modules:\s*\n((?:\s+-\s+\S+\n?)*)/.exec(fm)?.[1]?.match(/-\s+(\S+)/g) || []).map((x) => x.replace(/-\s+/, ''))
        const claimed = listed.length ? listed : [entry]
        for (const m of claimed) {
          if (!moduleClaims.has(m)) moduleClaims.set(m, [])
          moduleClaims.get(m).push(entry)
        }
      }
      for (const m of readdirSync(MODULES_DIR)) {
        if (!statSync(path.join(MODULES_DIR, m)).isDirectory()) continue
        const owners = moduleClaims.get(m) || []
        if (owners.length === 0) {
          add('critical', 'domain-spine', `src/modules/${m} is in no domain's lane`, 'code with no charter is exactly how work gets lost — a module exists, so a domain owns it', [],
            `Add "${m}" to the owning charter's modules: list (or create the domain)`)
        } else if (owners.length > 1) {
          add('critical', 'domain-spine', `src/modules/${m} is claimed by ${owners.length} charters: ${owners.join(', ')}`, 'one module, one lane', [],
            'Remove it from all but the owning charter')
        }
      }
    }
  }

  // Domain spine (ADR-025) — docs/domains/<d>/ is an agent's lane definition, so
  // the lane must actually be defined and claims on it must be unambiguous.
  {
    const DOMAINS_DIR = path.join(SPEC_PACK, 'domains')
    if (existsSync(DOMAINS_DIR)) {
      const schemaModels = new Set()
      const modelSources = new Map()
      const modelClaims = new Map() // model → [domains]
      for (const entry of readdirSync(DOMAINS_DIR)) {
        const dir = path.join(DOMAINS_DIR, entry)
        if (!statSync(dir).isDirectory()) continue
        const charter = path.join(dir, 'CHARTER.md')
        if (!existsSync(charter)) {
          add('critical', 'domain-spine', `Domain without a charter: ${entry}`, 'every domains/<d>/ needs CHARTER.md — it is the lane definition agents work from', [rel(dir)], 'Write the charter before putting documents in the domain')
          continue
        }
        const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(charter))?.[1] || ''
        const declared = /^domain:\s*(\S+)/m.exec(fm)?.[1]
        if (declared !== entry) {
          add('warning', 'domain-spine', `Charter domain mismatch: frontmatter says "${declared}", folder is "${entry}"`, path.basename(charter), [rel(charter)], 'Make the frontmatter match the folder')
        }
        const inModels = /owns_models:\s*\n((?:\s+-\s+\S+\n?)*)/.exec(fm)?.[1] || ''
        let sourceModels = new Set()
        let source = null
        try {
          const declaredSource = modelSourceFromFrontmatter(fm)
          const resolved = readDomainModelSource(ROOT, declaredSource)
          source = resolved.source
          sourceModels = resolved.models
          for (const model of sourceModels) {
            const previous = modelSources.get(model)
            if (previous && previous !== source) {
              add('critical', 'domain-spine', `Model ${model} appears in multiple model sources`, `${previous}, ${source}`, [rel(charter)], 'Resolve model identity before claiming ownership')
            }
            modelSources.set(model, source)
            schemaModels.add(model)
          }
        } catch (error) {
          add('critical', 'domain-spine', `Invalid model source for ${entry}`, error.message, [rel(charter)], 'Declare a readable in-workspace Prisma or SQL source')
        }
        for (const m of inModels.match(/-\s+(\S+)/g)?.map((x) => x.replace(/-\s+/, '')) || []) {
          if (!modelClaims.has(m)) modelClaims.set(m, [])
          modelClaims.get(m).push(entry)
          if (!sourceModels.has(m)) {
            add('warning', 'domain-spine', `Charter claims a model that is not in its model source: ${m}`, `domains/${entry}: ${source || '(invalid)'}`, [rel(charter)], 'Sync owns_models with the declared model_source')
          }
        }
        // Feature notes must declare the domain they sit in.
        for (const note of walk(path.join(dir, 'features'), '.md')) {
          const nfm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(note))?.[1] || ''
          const nd = /^domain:\s*(\S+)/m.exec(nfm)?.[1]
          if (nd !== entry) {
            add('critical', 'domain-spine', `Feature note in domains/${entry} declares domain "${nd || '(none)'}"`, path.basename(note), [rel(note)], 'A feature has one home — set domain: to the folder it lives in, or move it')
          }
        }
      }
      // The architecture invariant, applied to documentation: one owner per model.
      for (const [m, ds] of modelClaims) {
        if (ds.length > 1) {
          add('critical', 'domain-spine', `Model ${m} is claimed by ${ds.length} domains: ${ds.join(', ')}`, 'every operational table has exactly one owning domain (architecture invariant #1)', [], 'Pick the owner; the other domain reaches it through a contract')
        }
      }
      const unowned = [...schemaModels].filter((m) => !modelClaims.has(m))
      if (unowned.length) {
        add('info', 'domain-spine', `Models not yet claimed by any charter: ${unowned.length}`, unowned.join(', '), [], 'Coverage debt — claim them as charters mature')
      }
    }
  }

  // Lineage integrity — a doc marked superseded must carry a successor edge, so
  // "what replaced it" is answerable from the graph (RWANG lineage guard).
  for (const n of (g.nodes || []).filter(requiresSuccessor)) {
    if (!(g.edges || []).some((e) => e.to === n.id && e.type === 'supersedes')) {
      add('warning', 'lineage', 'Superseded doc without a successor edge', n.id, [n.path].filter(Boolean), 'Add **Superseded by:** [X](X.md) so the graph records what replaced it')
    }
  }
}

// ---- Check 4: superseded documents still cited as current ----------------
const superseded = allDocs.filter((f) => /\*\*Status:?\*\*[^\n]*supersed|\| \*\*Status\*\* \| Superseded/i.test(read(f)))
for (const s of superseded) {
  const name = path.basename(s)
  for (const f of allDocs) {
    if (f === s) continue
    const body = read(f)
    if (!body.includes(name)) continue
    // A superseded doc may legitimately cite another superseded doc (that is
    // history); a current doc is fine as long as it names the replacement.
    if (superseded.includes(f)) continue
    const cited = body.split('\n').filter((l) => l.includes(name))
    const flagged = /ADR-003/.test(body) || cited.every((l) => /supersede|แทน|ยกเลิก|cancelled|previous|earlier|เดิม/i.test(l))
    if (!flagged) {
      add('warning', 'contradiction', `Superseded doc cited without a marker: ${name}`, `cited in ${path.basename(f)}`, [rel(f)], `Mark the reference as superseded or point at the replacement`)
    }
  }
}

// ---- Check 5: appendix/interface drift vs the real code -----------------
// A graph node proves that a file exists and is linked. It does not prove that
// a human inventory contains the current route, count or semantic boundary.
// These checks are deliberately separate from doc-graph so stale prose cannot
// hide behind a fresh generated projection.
const appRoute = (f) => {
  const fileRel = rel(f)
  const dir = path.posix.dirname(fileRel).replace(/^src\/app\/?/, '')
  const segments = dir.split('/').filter(Boolean).filter((segment) => !/^\(.*\)$/.test(segment))
  return '/' + segments.join('/')
}

const routeFiles = walk(workspacePath(ROOT, 'src', 'app', 'api'), 'route.js')
const routes = routeFiles.map(appRoute).sort()
const tick = String.fromCharCode(96)
const escapeRegex = (value) => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
const documentedPath = (body, route) => {
  const escaped = escapeRegex(route)
  return body.includes(tick + route + tick) ||
    new RegExp(tick + escaped + '(?:\\?[^' + tick + ']+)?' + tick).test(body) ||
    body.includes('| ' + route + ' |')
}
const apiSpec = workspacePath(ROOT, 'docs', 'appendices', 'A-api-spec.md')
if (existsSync(apiSpec)) {
  const body = read(apiSpec)
  const missing = routes.filter((r) => !documentedPath(body, r))
  if (missing.length) {
    add('critical', 'staleness', 'API appendix does not list every current route', missing.join(', '), ['docs/appendices/A-api-spec.md'], 'Add every current endpoint to Appendix A before release')
  }
  const apiCount = /<!--\s*api-spec-counts:\s*route_handlers=(\d+)\s*-->/.exec(body)
  if (!apiCount) {
    add('critical', 'staleness', 'API appendix has no machine-checkable handler count', 'Missing api-spec-counts marker', ['docs/appendices/A-api-spec.md'], 'Add <!-- api-spec-counts: route_handlers=N --> and keep it equal to src/app/api route.js files')
  } else if (Number(apiCount[1]) !== routes.length) {
    add('critical', 'staleness', 'API appendix handler count is stale', 'declared ' + apiCount[1] + ', actual ' + routes.length, ['docs/appendices/A-api-spec.md'], 'Regenerate the count from src/app/api route.js files')
  }
}

const pageFiles = walk(workspacePath(ROOT, 'src', 'app'), 'page.jsx')
const pageRoutes = pageFiles.map(appRoute).sort()
const interfaceInventory = workspacePath(ROOT, 'docs', 'INTERFACE-INVENTORY.md')
if (existsSync(interfaceInventory)) {
  const body = read(interfaceInventory)
  const missing = pageRoutes.filter((r) => !documentedPath(body, r))
  if (missing.length) {
    add('critical', 'staleness', 'Interface inventory does not list every current page route', missing.join(', '), ['docs/INTERFACE-INVENTORY.md'], 'Add one interface row or an explicit grouping rule for every page route')
  }

  const marker = /<!--\s*interface-inventory-counts:\s*page_routes=(\d+);\s*operational_domain_keys=(\d+);\s*operational_subdomain_entries=(\d+);\s*business_home_shell_slots=(\d+)\s*-->/
  const declared = marker.exec(body)
  if (!declared) {
    add('critical', 'staleness', 'Interface inventory has no machine-checkable coverage marker', 'Missing interface-inventory-counts marker', ['docs/INTERFACE-INVENTORY.md'], 'Add the route/domain count marker and keep it equal to the source registry')
  } else {
    const domainConfig = read(workspacePath(ROOT, 'src', 'config', 'domains.js'))
    const domainKeys = [...domainConfig.matchAll(/^\s*key:\s*'([^']+)',/gm)].map((m) => m[1])
    const subdomainEntries = [...domainConfig.matchAll(/\{\s*label:\s*'[^']+',\s*path:/g)].length
    const expected = [
      pageRoutes.length,
      domainKeys.filter((key) => key !== 'business-home').length,
      subdomainEntries - (domainKeys.includes('business-home') ? 1 : 0),
      domainKeys.filter((key) => key === 'business-home').length,
    ]
    const actual = declared.slice(1).map(Number)
    if (actual.some((value, index) => value !== expected[index])) {
      add('critical', 'staleness', 'Interface inventory coverage marker is stale', 'declared ' + actual.join('/') + ', actual ' + expected.join('/'), ['docs/INTERFACE-INVENTORY.md', 'src/config/domains.js'], 'Reconcile the interface registry with page routes and src/config/domains.js')
    }
  }
}
const schema = workspacePath(ROOT, 'prisma', 'schema.prisma')
const dbSpec = workspacePath(ROOT, 'docs', 'appendices', 'B-db-schema.md')
if (existsSync(schema) && existsSync(dbSpec)) {
  const models = [...read(schema).matchAll(/^model\s+(\w+)/gm)].map((m) => m[1])
  const body = read(dbSpec)
  const missing = models.filter((m) => !body.includes(m))
  if (missing.length) {
    add('warning', 'staleness', 'DB appendix is missing models', missing.join(', '), ['docs/appendices/B-db-schema.md'], 'Add the models to Appendix B')
  }
}

// ---- Check 6: numeric claims that go stale ------------------------------
const testCount = walk(workspacePath(ROOT, 'tests'), '.test.js').length + walk(workspacePath(ROOT, 'tests'), '.spec.js').length
const claimPattern = /(\d+)\s*(?:Vitest|vitest)[^\n]{0,40}?(\d+)?\s*(?:Playwright|playwright)?/g
for (const f of allDocs) {
  const body = read(f)
  for (const line of body.split('\n')) {
    const m = line.match(/(\d+)\s*(?:unit\/integration|Vitest)\b/i)
    if (m && Number(m[1]) < 100 && /test/i.test(line)) {
      add('info', 'staleness', 'Possibly stale test count', `"${line.trim().slice(0, 110)}"`, [rel(f)], `Current suite: 129 Vitest + 28 Playwright across ${testCount} files`)
    }
  }
}

// ---- Check 7: routes with no requirement anchor (ratchet) ----------------
// The other checks only fire on code that *opts in* by annotating: an `@req`
// naming an undeclared id is a CRITICAL, but a file naming nothing at all is
// invisible. A whole page could be added with no FR, no note and no test while
// every governance command reported green (.brain/rca/2026-08-17-governance-
// did-not-govern.md). This closes that gap without demanding a retrofit of the
// 47 routes that predate it: the baseline is the debt we accept, and it may
// only shrink. Anything not in it is new, and new orphans are a CRITICAL.
//
// Depends on a fresh graph — run docs:graph before this, and docs:check after,
// or a stale graph will hide a route this is meant to catch.
const BASELINE = path.join(SPEC_PACK, '.route-anchor-baseline.json')
if (existsSync(GRAPH)) {
  const g = JSON.parse(read(GRAPH))
  const codeByPath = new Map(g.nodes.filter((n) => n.type === 'code_file').map((n) => [n.path, n]))
  const implementers = new Set(g.edges.filter((e) => e.type === 'implements').map((e) => e.from))
  const anchored = (routeNode) => {
    const code = codeByPath.get(routeNode.path)
    return Boolean(code && implementers.has(code.id))
  }
  const orphans = g.nodes.filter((n) => n.type === 'route' && !anchored(n)).map((n) => n.path).sort()
  const baseline = existsSync(BASELINE) ? JSON.parse(read(BASELINE)).routes || [] : []
  const known = new Set(baseline)

  const introduced = orphans.filter((p) => !known.has(p))
  if (introduced.length) {
    add('critical', 'route-anchor', `${introduced.length} route(s) implement no declared requirement`, introduced.join(', '), introduced,
      'Create or reconcile the canonical FR record at its registry-selected path and add `@req FR-xxx` to the route; PRD-SDD is a generated compatibility export')
  }
  const repaid = baseline.filter((p) => !orphans.includes(p))
  if (repaid.length) {
    add('info', 'route-anchor', `${repaid.length} baseline route(s) are now anchored`, repaid.join(', '), [rel(BASELINE)],
      'Remove them from .route-anchor-baseline.json so the ratchet keeps its ground')
  }
  const remaining = orphans.length - introduced.length
  if (remaining) {
    add('info', 'route-anchor', `${remaining} route(s) carry no requirement anchor (accepted debt)`, `baseline: ${rel(BASELINE)}`, [rel(BASELINE)],
      'Annotate them as their FRs get declared; the baseline may only shrink')
  }
}

// ---- Check 8: hand-built viewer fixtures (ratchet) -----------------------
// Three authorization holes shipped with a green suite because every test built
// its viewer by hand, in shapes `resolveViewer` cannot produce — typically
// `{ role: 'OWNER', visibleBusinessIds: [...] }` with no `ownedBusinessIds`.
// The guard ran, the test passed, and the hole was invisible from inside the
// suite (.brain/rca/2026-08-16-global-role-is-not-per-business-authority.md).
//
// `tests/factories/viewer.js` is now the sanctioned constructor, and it enforces
// the resolver's invariants so the impossible viewer cannot be built. This check
// keeps new hand-built ones out. Files that legitimately construct *Membership*
// rows rather than viewers — chiefly the resolver's own test — are exempt.
const VIEWER_BASELINE = path.join(SPEC_PACK, '.viewer-fixture-baseline.json')
const VIEWER_EXEMPT = new Set([
  // Owns the contract: it feeds real Membership rows to the real resolver, so
  // its `role:` literals are inputs, not viewers.
  'tests/unit/viewer-gate.test.js',
  'tests/factories/viewer.js',
  'tests/unit/viewer-factory-contract.test.js',
  // Owns the authorization predicate. Its hand-built viewers are adversarial
  // *inputs* — `{ role: 'OWNER', visibleBusinessIds: [x] }` is exactly the shape
  // that must be refused, and the file asserts `false` for every one of them.
  // A fixture that pretends to be a real viewer is dangerous because a guard
  // then passes on it; a literal that exists to prove refusal cannot have that
  // failure mode. Its realistic viewers come from `resolveViewer` against the
  // real database.
  'tests/unit/viewer-authority.test.js',
])
{
  const roleLiteral = /\brole:\s*['"](OWNER|MEMBER|DEV)['"]/
  const viewerField = /visibleBusinessIds|ownedBusinessIds|domainsByBusinessId|visibleDomains|isPlatform/
  // A `role:` that sits in a **Membership row or a Membership mutation payload**
  // is data, not a viewer. Every field listed here belongs to Membership or to a
  // call that changes one; none has ever appeared on a viewer, so suppressing
  // them is provable rather than a fudge.
  //
  // This has now been widened twice, both times because the check fired on
  // something that was not a viewer: first a Prisma mock (`personId`,
  // `domainKeysJson`), then a service call (`membershipId`). Each time the cheap
  // move was to restructure the test around the guard — and each time that would
  // have documented a workaround and weakened the real signal everywhere else
  // (.brain/rca/2026-08-17-a-guard-that-teaches-a-workaround.md).
  //
  // Fourth widening, 2026-09-12, same shape as the first three and with the same
  // proof. `grantBusinessMembership({ …, role: 'MEMBER', domainKeys: [...],
  // grantSource: 'ADMIN', scopeType: 'BUSINESS' })` is a Membership mutation
  // payload (FR-191); the `role:` sat on a line carrying `domainKeys` rather
  // than `domainKeysJson`, and an `expect(...visibleBusinessIds)` assertion ten
  // lines away supplied the viewer-field half. None of `domainKeys`,
  // `grantSource` or `scopeType` has ever appeared on a viewer — `resolveViewer`
  // emits `visibleDomains` and `domainsByBusinessId` — so suppressing them is
  // provable, not a fudge. Widening here rather than restructuring the test is
  // this script's own instruction in the CRITICAL below.
  const membershipRow = /personId|membershipId|domainKeysJson|domainKeys|grantSource|scopeType|employeeRef|branchId|tenantId/
  // A call to the sanctioned factory is the behaviour this check exists to
  // produce, so its own argument list must never be the evidence against a file.
  // `makeViewer({ visibleBusinessIds: [], ownedBusinessIds: [], role: 'MEMBER' })`
  // is correct usage, and a factory call ten lines above an unrelated `role:`
  // supplied the "resolver-only field" half of the heuristic for free — so
  // adopting the factory could make a file *start* failing. That is the third
  // widening, and the first where the false positive pointed at the very thing
  // the guard is trying to encourage
  // (.brain/rca/2026-08-17-a-guard-that-teaches-a-workaround.md).
  const FACTORY_CALL = /\b(?:makeViewer|ownsElsewhere|makeDevViewer)\s*\(/
  /** Line indices spanned by a sanctioned factory call, matched by paren depth. */
  const factorySpan = (lines) => {
    const inside = new Set()
    for (let i = 0; i < lines.length; i += 1) {
      const match = FACTORY_CALL.exec(lines[i])
      if (!match) continue
      let depth = 0
      let started = false
      for (let j = i; j < lines.length; j += 1) {
        const from = j === i ? match.index : 0
        for (const ch of lines[j].slice(from)) {
          if (ch === '(') { depth += 1; started = true }
          else if (ch === ')') depth -= 1
        }
        inside.add(j)
        if (started && depth <= 0) break
      }
    }
    return inside
  }
  const offenders = []
  for (const file of walk(workspacePath(ROOT, 'tests'), '.js')) {
    const relative = rel(file)
    if (VIEWER_EXEMPT.has(relative)) continue
    // Comments are stripped before matching. A viewer literal's fields appear
    // in code; prose about them does not build one. Without this, a file that
    // had genuinely been repaid to use the factory still tripped the check,
    // because a comment *explaining* the old hand-built shape sat within ten
    // lines of an unrelated `role:` in a mutation payload — which teaches the
    // next person to delete the explanation rather than fix the fixture.
    const lines = maskExpectedViewerAssertions(read(file))
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, ''))
    // Factory-call lines are blanked for BOTH halves of the test: they can
    // neither be the offending `role:` nor supply the resolver-only field that
    // convicts a neighbouring one.
    const factory = factorySpan(lines)
    const evidence = lines.map((line, i) => (factory.has(i) ? '' : line))
    // Proximity, not parsing: a `role:` within ten lines of a resolver-only
    // field is a viewer literal in every real occurrence in this repository.
    const hit = evidence.some((line, i) =>
      roleLiteral.test(line)
      && !membershipRow.test(line)
      && viewerField.test(evidence.slice(Math.max(0, i - 10), i + 11).join('\n')))
    if (hit) offenders.push(relative)
  }
  offenders.sort()
  const baseline = existsSync(VIEWER_BASELINE) ? JSON.parse(read(VIEWER_BASELINE)).files || [] : []
  const known = new Set(baseline)

  const introduced = offenders.filter((f) => !known.has(f))
  if (introduced.length) {
    add('critical', 'viewer-fixture', `${introduced.length} test file(s) build a viewer by hand`, introduced.join(', '), introduced,
      'Use makeViewer()/ownsElsewhere() from tests/factories/viewer.js — never widen .viewer-fixture-baseline.json to silence this. ' +
      'If this file does NOT build a viewer (a Membership DB row also carries `role:`), fix the heuristic in this script — do not move the code to escape it')
  }
  const repaid = baseline.filter((f) => !offenders.includes(f))
  if (repaid.length) {
    add('info', 'viewer-fixture', `${repaid.length} baseline file(s) no longer build a viewer by hand`, repaid.join(', '), [rel(VIEWER_BASELINE)],
      'Remove them from .viewer-fixture-baseline.json so the ratchet keeps its ground')
  }
  const remaining = offenders.length - introduced.length
  if (remaining) {
    add('info', 'viewer-fixture', `${remaining} test file(s) still build viewers by hand (accepted debt)`, `baseline: ${rel(VIEWER_BASELINE)}`, [rel(VIEWER_BASELINE)],
      'Migrate them to the factory; the baseline may only shrink')
  }
}

// ---- Check 9: hand-copied enum lists (ratchet) ---------------------------
// CLAUDE.md already says it: `src/lib/validation/enums.js` is the single source
// of truth and an enum list is never hand-copied. That was prose, so it was not
// enforced, and 25 copies accumulated.
//
// The cost is not theoretical. `WORK_STATUSES` has seven values; two separate
// copies — KanbanBoard and the FR-009 execution mode bodies — both spell out
// six and both drop the same one, `CANCELLED`. A WorkItem in that status renders
// in no column and appears on no board, silently. Two independent copies losing
// the *same* value is the signature of a list copied from another copy.
//
// This check deliberately does NOT judge whether a given copy is wrong: a subset
// can be a legitimate filter (terminal statuses, active-only), and a guard that
// guesses at intent produces false positives, which teach people to restructure
// code to dodge it rather than fix it. It only refuses NEW copies, against a
// shrink-only baseline — the same shape as checks 7 and 8.
const ENUM_BASELINE = path.join(SPEC_PACK, '.enum-copy-baseline.json')
const ENUM_SOURCE = workspacePath(ROOT, 'src', 'lib', 'validation', 'enums.js')
if (existsSync(ENUM_SOURCE)) {
  const enums = new Map()
  for (const m of read(ENUM_SOURCE).matchAll(/export const ([A-Z_0-9]+)\s*=\s*\[([^\]]*)\]/g)) {
    const values = [...m[2].matchAll(/'([^']+)'/g)].map((v) => v[1])
    // Two shared members is coincidence (many enums share DONE/ACTIVE); three
    // spelled-out members of one enum in one file is a copy.
    if (values.length >= 3) enums.set(m[1], values)
  }

  // The members must be CO-LOCATED, not merely present somewhere in the file.
  // The first version counted literals file-wide, and immediately produced a
  // false positive with a real cost: progress-service.js uses three unrelated
  // single-value comparisons — `status: { not: 'ARCHIVED' }` at line 55,
  // `m.status !== 'DONE'` at 118, `p.status === 'ACTIVE'` at 135 — sixty lines
  // apart, which is not a copied list by any reading. An agent "repaid" it by
  // rewriting the exclusion filter into an inclusion filter, silently changing
  // which rows count toward a progress roll-up.
  //
  // A hand-copied list is compact by nature: an array, a column map, a
  // status→label object. Requiring three distinct members inside a five-line
  // window is what separates a list from a vocabulary used across a file.
  // Third narrowing, 2026-08-17, and the one that matters most: only literals
  // that are actually LIST ELEMENTS count. The check previously counted every
  // quoted uppercase literal, so on its first full review 8 of its 10 findings
  // turned out not to be copies at all:
  //
  //   mapping value   KIND_TO_ENDPOINT = { project: 'PROJECT', ... }
  //                   DEFAULT_ITEM_SUBTYPE = { SOFTWARE_SPRINT: 'TASK', ... }
  //   mapping pair    [['portfolio', 'PORTFOLIO'], ['tenant', 'TENANT'], ...]
  //   call argument   nodeKey('PROJECT', projectId)
  //   comparison      workspace.scopeType === 'PORTFOLIO'
  //   JSDoc union     @returns {{ principalType: 'STAFF'|'CUSTOMER'|... }}
  //
  // None of those is a list that can drift out of step with the enum, and the
  // report actively misled about one: `DEFAULT_ITEM_SUBTYPE` was called an
  // "INCOMPLETE copy of ITEM_SUBTYPES missing BUG/VALIDATION/…", when it is a
  // per-mode default — one entry per execution mode, deliberately choosing DEAL
  // over the contract's first entry ACCOUNT. Adding the "missing" values would
  // have corrupted it. That is the failure the earlier narrowing was written
  // about: a finding phrased as "missing X" invites adding X.
  //
  // A list element is a literal whose preceding non-space character is `[` or
  // `,` (looking back through line breaks for a wrapped array). A line that also
  // carries a lower-case quoted string is a mapping pair, not a list.
  const listElements = (lines) => {
    const out = lines.map(() => new Set())
    let prevTail = ''
    lines.forEach((raw, idx) => {
      const line = raw.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '')
      if (!/'[a-z][^']*'/.test(line)) {
        for (const m of line.matchAll(/'([A-Z][A-Z_0-9]{2,})'/g)) {
          const before = line.slice(0, m.index).replace(/\s+$/, '')
          const prev = before ? before.slice(-1) : prevTail
          if (prev === '[' || prev === ',') out[idx].add(m[1])
        }
      }
      const trimmed = line.replace(/\s+$/, '')
      if (trimmed) prevTail = trimmed.slice(-1)
    })
    return out
  }

  const WINDOW = 5
  const offenders = []
  for (const file of walk(workspacePath(ROOT, 'src'), '.js').concat(walk(workspacePath(ROOT, 'src'), '.jsx'))) {
    if (path.resolve(file) === path.resolve(ENUM_SOURCE)) continue
    const lines = read(file).split('\n')
    const perLine = listElements(lines)
    const fileLiterals = new Set(perLine.flatMap((s) => [...s]))
    for (const [name, values] of enums) {
      let clustered = false
      for (let i = 0; i < lines.length && !clustered; i += 1) {
        const window = new Set(perLine.slice(i, i + WINDOW).flatMap((s) => [...s]))
        if (values.filter((v) => window.has(v)).length >= 3) clustered = true
      }
      if (!clustered) continue
      // `missing` is still reported file-wide: a value mentioned anywhere in the
      // file is handled somewhere, and the dangerous case is the one that is
      // mentioned nowhere at all.
      const missing = values.filter((v) => !fileLiterals.has(v))
      offenders.push({ key: `${rel(file)}::${name}`, missing })
    }
  }
  offenders.sort((a, b) => a.key.localeCompare(b.key))

  const baseline = existsSync(ENUM_BASELINE) ? JSON.parse(read(ENUM_BASELINE)).copies || [] : []
  const known = new Set(baseline)
  const introduced = offenders.filter((o) => !known.has(o.key))
  if (introduced.length) {
    add('critical', 'enum-copy', `${introduced.length} hand-copied enum list(s)`,
      introduced.map((o) => `${o.key}${o.missing.length ? ` (missing ${o.missing.join(', ')})` : ''}`).join(' · '),
      introduced.map((o) => o.key.split('::')[0]),
      'Import the list from src/lib/validation/enums.js and derive from it — never widen .enum-copy-baseline.json to silence this. ' +
      'If these literals are genuinely unrelated to that enum, fix the matcher in this script — do not rename the values to escape it')
  }
  const currentKeys = new Set(offenders.map((o) => o.key))
  const repaid = baseline.filter((k) => !currentKeys.has(k))
  if (repaid.length) {
    add('info', 'enum-copy', `${repaid.length} baseline entr(ies) no longer copy an enum`, repaid.join(', '), [rel(ENUM_BASELINE)],
      'Remove them from .enum-copy-baseline.json so the ratchet keeps its ground')
  }
  const remaining = offenders.length - introduced.length
  if (remaining) {
    const incomplete = offenders.filter((o) => known.has(o.key) && o.missing.length)
    add('info', 'enum-copy', `${remaining} hand-copied enum list(s) remain (accepted debt)`,
      `${incomplete.length} of them are INCOMPLETE copies — those are the ones that silently drop a value: ${incomplete.slice(0, 6).map((o) => `${o.key} missing ${o.missing.join('/')}`).join(' · ')}`,
      [rel(ENUM_BASELINE)],
      'Derive from enums.js; the baseline may only shrink')
  }
}

// ---- Check 9b: every Prisma model is covered by the backup snapshot -------
// SNAPSHOT_MODELS is a hand-maintained mirror of prisma/schema.prisma, and until
// now nothing related the two. A model added to the schema and forgotten here
// fails in one of two ways, and which one you get is luck: with a foreign key
// into the swept graph the restore crashes, without one it silently succeeds
// while never exporting, deleting or restoring that table — so a "restored"
// installation keeps rows from before the restore, pointing at ids that no
// longer mean the same thing.
//
// That second branch is data corruption during disaster recovery, which is why
// this is a CRITICAL rather than a warning. It ran latent through two shipped
// requirements: FR-079/FR-080 added three integration models that were never
// listed, and stayed green only because no test ever created a row in them.
// Full account: .brain/rca/2026-08-18-snapshot-model-list-drifted-from-the-schema.md
//
// Membership is checkable; ORDER is not. Parent-before-child is a property of
// the relation graph, not of this list, and the restore integration test is what
// proves it. Both incidents so far came from membership.
const BACKUP_SERVICE = workspacePath(ROOT, 'src', 'modules', 'project-manager', 'application', 'backup-service.js')
const PRISMA_SCHEMA = workspacePath(ROOT, 'prisma', 'schema.prisma')
if (existsSync(BACKUP_SERVICE) && existsSync(PRISMA_SCHEMA)) {
  // Prisma client accessors are the model name with a lower-cased first letter.
  const accessor = (model) => model[0].toLowerCase() + model.slice(1)
  const schemaModels = [...read(PRISMA_SCHEMA).matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => accessor(m[1]))

  const source = read(BACKUP_SERVICE)
  // Strip line comments first: the list carries prose naming models it does not
  // list, and a comment must never be able to satisfy this check.
  const uncommented = (block) => block.replace(/\/\/.*$/gm, '')
  const listBlock = source.match(/const SNAPSHOT_MODELS = \[([\s\S]*?)\]/)
  const exclBlock = source.match(/export const SNAPSHOT_EXCLUDED_MODELS = \{([\s\S]*?)\n\}/)
  const listed = listBlock ? [...uncommented(listBlock[1]).matchAll(/'([a-zA-Z_][a-zA-Z0-9_]*)'/g)].map((m) => m[1]) : []
  // Keys only. Each value is the reason, and a key with an empty reason is not
  // an exclusion — it is the omission this pair exists to stop.
  const excluded = exclBlock
    ? [...uncommented(exclBlock[1]).matchAll(/^\s{2}(\w+):\s*([\s\S]*?)(?=^\s{2}\w+:|$)/gm)]
      .map((m) => ({ name: m[1], reason: m[2].replace(/[\s'+,]/g, '') }))
    : []

  if (!listBlock) {
    add('critical', 'snapshot-coverage', 'SNAPSHOT_MODELS could not be parsed', rel(BACKUP_SERVICE), [rel(BACKUP_SERVICE)],
      'This check derives snapshot coverage from that array. If it was renamed or reshaped, update this check with it')
  } else {
    const covered = new Set([...listed, ...excluded.map((e) => e.name)])
    const uncovered = schemaModels.filter((m) => !covered.has(m))
    if (uncovered.length) {
      add('critical', 'snapshot-coverage', `${uncovered.length} Prisma model(s) absent from the backup snapshot`,
        uncovered.join(', '), [rel(BACKUP_SERVICE), rel(PRISMA_SCHEMA)],
        'Add each to SNAPSHOT_MODELS in restore order (parents first), or to SNAPSHOT_EXCLUDED_MODELS with the reason it ' +
        'cannot be restored. Then create a real row for it in tests/integration/backup.test.js — a model listed but never ' +
        'written by any fixture is exactly how the last three stayed hidden')
    }

    // A listed name with no model behind it crashes at `tx[model].deleteMany()`
    // during a restore — the one code path nobody exercises until they need it.
    const known = new Set(schemaModels)
    const phantom = listed.filter((m) => !known.has(m))
    if (phantom.length) {
      add('critical', 'snapshot-coverage', `${phantom.length} snapshot entr(ies) name no Prisma model`,
        phantom.join(', '), [rel(BACKUP_SERVICE)],
        'A renamed or removed model leaves an entry that throws mid-restore. Remove it, or rename it to match the schema')
    }

    const reasonless = excluded.filter((e) => e.reason.length < 20)
    if (reasonless.length) {
      add('critical', 'snapshot-coverage', `${reasonless.length} exclusion(s) carry no reason`,
        reasonless.map((e) => e.name).join(', '), [rel(BACKUP_SERVICE)],
        'An exclusion without a stated reason is indistinguishable from having forgotten the model. Write why it is not restorable')
    }

    const staleExclusions = excluded.filter((e) => !known.has(e.name))
    if (staleExclusions.length) {
      add('info', 'snapshot-coverage', `${staleExclusions.length} exclusion(s) name no Prisma model`,
        staleExclusions.map((e) => e.name).join(', '), [rel(BACKUP_SERVICE)],
        'Drop them from SNAPSHOT_EXCLUDED_MODELS so the list keeps meaning what it says')
    }
  }
}

// ---- Check 10: mutating routes must resolve a viewer (ratchet) ------------
// On 2026-08-17 a review found `POST /api/projects/{id}/team` resolving no
// viewer while the service behind it wrote a Membership whose `role` came
// straight from the request body — one unauthenticated request minted
// business-owner authority. It was not an oversight in one file: 39 of 61 route
// files resolved no viewer, and the SEC-001 guard `assertWorkspaceInScope` was
// called by nothing.
//
// Reads are a separate argument. A handler that WRITES and cannot say who is
// asking is not.
const ROUTE_VIEWER_BASELINE = path.join(SPEC_PACK, '.route-viewer-baseline.json')
{
  const MUTATING = /export\s+async\s+function\s+(POST|PATCH|PUT|DELETE)\b/
  // resolvePosRequest (FR-301) resolves through resolveRequestViewer.
  const RESOLVES = /resolveRequestViewer|resolveViewer|resolvePosRequest/
  // Structurally exempt, not baselined debt: authentication lifecycle endpoints
  // establish or clear the session and therefore cannot require a viewer first.
  // They are exemptions rather than baseline entries because resolving a viewer
  // there would be a broken authentication boundary. reset-password (FR-104) is
  // the same class: the caller's only credential is the handed-over token, and
  // demanding a session from someone locked out of theirs is the broken boundary.
  // signup (FR-120) is the extreme case of the same rule — it is the route that
  // brings the identity into existence, so there is not yet a Person for a
  // viewer to resolve to. It belongs here rather than in the baseline for the
  // reason the baseline exists to keep straight: the baseline records routes
  // that SHOULD resolve a viewer and do not, and adding a structurally
  // exempt one would make that list mean two different things at once.
  const IS_AUTH_LIFECYCLE_ENDPOINT = (p) =>
    p.includes('/api/auth/login/') || p.includes('/api/auth/logout/') ||
    p.includes('/api/auth/signup/') ||
    p.includes('/api/auth/reset-password/') || p.split('/').includes('session') ||
    // FR-301 / ADR-127 — the screen lock's own session transitions. They act on
    // the cookie's Session, including a locked one that has no viewer. Named
    // path by path so a later pos-lock write (settings, pins) is still checked.
    p.includes('/api/auth/pos-lock/heartbeat/') || p.includes('/api/auth/pos-lock/lock/') ||
    p.includes('/api/auth/pos-lock/unlock/')
  // FR-123 / ADR-052 — the plugin credential lifecycle is the same class one
  // boundary out. `POST /api/plugin/auth/token` authenticates with a one-time
  // PKCE-bound authorization code and `POST /api/plugin/auth/revoke` with the
  // opaque bearer itself; neither caller has a browser session, and the plugin
  // is a public client precisely so it never holds one. Requiring
  // resolveRequestViewer there would not add a check, it would add a second,
  // wrong identity boundary — which is the same reason login/logout sit here.
  // They are exemptions and not baseline entries for the reason stated above:
  // the baseline records routes that SHOULD resolve a viewer and do not.
  // `/authorize` is deliberately NOT exempt. Since ADR-052 D4 it is the one
  // file in the family with a mutating export — `POST`, the consent screen's
  // own form submission — and that handler resolves a browser viewer, which is
  // the whole point of the consent gate. (Its `GET` mints nothing and reads no
  // session, so this check has nothing to say about it either way.)
  const IS_PLUGIN_AUTH_LIFECYCLE_ENDPOINT = (p) =>
    p.includes('/api/plugin/auth/token/') || p.includes('/api/plugin/auth/revoke/')
  // FR-143 / FR-144 / ADR-059 — the edge device job routes are the same class one
  // boundary further out again. A Zuri Edge Device sits on a customer premise
  // behind NAT and holds no browser session by construction (ADR-041); it
  // authenticates with its own Business-scoped credential through
  // `resolveEdgeDeviceContext`, and every one of these handlers refuses 401
  // without one. Requiring `resolveRequestViewer` here would add a second, wrong
  // identity boundary rather than a check — the same reason login/logout and the
  // plugin token lifecycle sit here. Named path by path, not by pattern, so a
  // future route cannot claim device authentication by sitting in the folder.
  const IS_EDGE_DEVICE_ENDPOINT = (p) =>
    p.includes('/api/edge/extraction-jobs/claim/') ||
    p.includes('/api/edge/extraction-jobs/[id]/complete/') ||
    // FR-265/ADR-100 D2: the five conversation-job paths and the residency poll
    // that used to be exempted after this line are withdrawn. Their exemptions go
    // with them — an allowance for a route that no longer exists is an allowance
    // waiting to be inherited by whatever is created at that path next.
    p.includes('/api/edge/extraction-jobs/[id]/fail/')
  const offenders = []
  for (const file of walk(workspacePath(ROOT, 'src', 'app', 'api'), '.js')) {
    if (path.basename(file) !== 'route.js') continue
    if (IS_AUTH_LIFECYCLE_ENDPOINT(rel(file)) || IS_PLUGIN_AUTH_LIFECYCLE_ENDPOINT(rel(file)) || IS_EDGE_DEVICE_ENDPOINT(rel(file)) ||
      // ADR-061/FR-149 and FR-152: the two deployment-only worker endpoints authenticate a
      // timing-safe bearer (ZURI_LINE_WORKER_TOKEN); no browser viewer exists on a worker tick.
      rel(file) === 'src/app/api/line-oa/worker/route.js' ||
      rel(file) === 'src/app/api/line-oa/rich-menu-worker/route.js' ||
      // ADR-086 D5 / FR-218 (owner-approved 2026-09-13): agents on other machines report one
      // session's usage under the deployment bearer ZURI_PROGRAMME_USAGE_TOKEN, checked in constant
      // time before the body is read; the agent has no browser session by construction. Proven by
      // tests/unit/programme-usage-reports.test.js.
      rel(file) === 'src/app/api/platform/programme-usage-reports/route.js' ||
      // ADR-091 D1, D2 / FR-230 (owner decision 2026-09-14): the nightly retention sweep's
      // scheduled entry point, called once a day by scripts/server-retention-sweep-worker.mjs under
      // the deployment bearer ZURI_RETENTION_SWEEP_TOKEN, checked in constant time before any work
      // happens; the host scheduler has no browser session by construction, same class as the LINE
      // worker and the programme usage reports endpoint above. Proven by
      // tests/unit/crm-retention-sweep-route.test.js.
      rel(file) === 'src/app/api/crm/retention-sweep/route.js' ||
      // ADR-093 D5 / FR-245 archive expiry is deployment-authenticated with the
      // same bearer and proves refusal before work in its route unit test.
      // tests/unit/crm-archive-expiry-route.test.js.
      rel(file) === 'src/app/api/crm/archive-expiry/route.js' ||
      // ADR-091 D2 / FR-230: the Integration raw LINE retention trigger uses the
      // deployment bearer ZURI_RETENTION_SWEEP_TOKEN, compared before any work.
      // tests/unit/raw-line-retention-sweep-route.test.js proves the 401 path.
      rel(file) === 'src/app/api/integration/raw-retention-sweep/route.js' ||
      // ADR-091 D2 / FR-230: the Agent trace retention trigger uses the deployment
      // bearer ZURI_RETENTION_SWEEP_TOKEN, compared before any work.
      // tests/unit/agent-trace-retention-sweep-route.test.js proves the 401 path.
      rel(file) === 'src/app/api/agent/trace-retention-sweep/route.js' ||
      // FR-230 / ADR-091: owner-requested MSP maintenance counterpart. Separate
      // deployment bearer is checked before work; no browser/model authority.
      // tests/unit/msp-retention-route-worker.test.js proves refusal and scope.
      rel(file) === 'src/app/api/agent/memory-retention/route.js' ||
      // ADR-095 D3 / FR-249, NFR-023: the usage-event rollup's scheduled entry point, called
      // once a day under the deployment bearer ZURI_USAGE_ROLLUP_TOKEN, checked in constant time
      // before any work happens — same class as the retention sweep above, same reason. Proven
      // by tests/unit/usage-events.test.js.
      rel(file) === 'src/app/api/platform/usage-events/rollup/route.js' ||
      // ADR-087 D1 / FR-220: harness pairing start is anonymous and bounded (no credential minted),
      // and poll is authenticated by the initiating device secret, exactly as FR-144's edge pairing
      // start/poll are; approve keeps its browser viewer. Proven by tests/unit/harness-pairing.test.js.
      rel(file) === 'src/app/api/platform/harness-pairing/start/route.js' ||
      rel(file) === 'src/app/api/platform/harness-pairing/poll/route.js' ||
      // FR-310 / ADR-130: a queue display has no browser session by construction. It exchanges a
      // one-time, ten-minute code (created by a signed-in Business OWNER) for a Branch-scoped token,
      // rate limited before any lookup. Proven by tests/integration/fr310-walk-in-queue.test.js.
      rel(file) === 'src/app/api/display/pair/route.js' ||
      // FR-316 / ADR-132: the venue clock tablet has no browser session by construction. Both writes
      // authenticate the enrolled device cookie (an OWNER enrolls it) before anything else, then a
      // one-time code or the person's PIN under attempt limits. Proven by
      // tests/integration/fr316-clock-pin.test.js.
      rel(file) === 'src/app/api/clock/activate/route.js' ||
      rel(file) === 'src/app/api/clock/punch/route.js' ||
      // FR-144 browser/QR approval: start mints no key; poll requires the
      // initiating Desktop secret and a consumed owner approval with fresh
      // Business authority. approve MUST keep its browser viewer check.
      // Proven by edge-pairing-routes.test.js and edge-pairing.test.js.
    rel(file) === 'src/app/api/edge/pairing/start/route.js' ||
    rel(file) === 'src/app/api/edge/pairing/poll/route.js' ||
    // @req FR-274 — Notion's initial challenge and signed event protocol has no
    // browser viewer. This one exact public receiver authenticates later events
    // with raw-body HMAC (ADR-109 D2); never exempt the integrations namespace.
    rel(file) === 'src/app/api/integrations/notion/webhook/route.js') continue
    const body = read(file)
    if (!MUTATING.test(body)) continue
    // @req FR-281/FR-282, SDD-112 — this one approved machine receiver
    // resolves a report-only binding inside its locked receiving transaction. A
    // Person/session would be the wrong principal. Admit only the exact path
    // with both strict bearer precheck and committed receiver delegation;
    // never exempt the growth namespace or add viewer-baseline debt.
    if (isMarketingReportMachineReceiver(rel(file), body)) continue
    if (RESOLVES.test(body)) continue
    offenders.push(rel(file))
  }
  offenders.sort()
  const baseline = existsSync(ROUTE_VIEWER_BASELINE) ? JSON.parse(read(ROUTE_VIEWER_BASELINE)).routes || [] : []
  const known = new Set(baseline)
  const introduced = offenders.filter((f) => !known.has(f))
  if (introduced.length) {
    add('critical', 'route-viewer', `${introduced.length} mutating route(s) resolve no viewer`, introduced.join(', '), introduced,
      'Resolve the request viewer and pass it to the service, which must fail closed without one — never widen .route-viewer-baseline.json to silence this. ' +
      'If this handler genuinely needs no caller identity, say why in a comment on the file and raise it with an owner rather than baselining it')
  }
  const repaid = baseline.filter((f) => !offenders.includes(f))
  if (repaid.length) {
    add('info', 'route-viewer', `${repaid.length} baseline route(s) now resolve a viewer`, repaid.join(', '), [rel(ROUTE_VIEWER_BASELINE)],
      'Remove them from .route-viewer-baseline.json so the ratchet keeps its ground')
  }
  const remaining = offenders.length - introduced.length
  if (remaining) {
    add('info', 'route-viewer', `${remaining} mutating route(s) still resolve no viewer (accepted debt)`, `baseline: ${rel(ROUTE_VIEWER_BASELINE)}`, [rel(ROUTE_VIEWER_BASELINE)],
      'Each one is a write nobody can attribute; the baseline may only shrink')
  }
}

// ---- Check 11: a client mutation must be able to report its own failure ----
// `PermissionRow.save` had `try { await api(...) } finally { setBusy(false) }`
// with no `catch`: a refused save un-greyed the button, wrote nothing, and said
// nothing. Three quarters of that page's rows failed on every click and the page
// looked fine. It was fixed at one site; a review then found twelve more.
//
// This does NOT use a proximity window. Three separate false positives from
// proximity heuristics in one day — each of which cost real work, one of which
// changed a progress calculation — were enough. It brace-matches the actual
// `try` blocks and asks whether the call sits inside one that has a `catch`.
const API_CATCH_BASELINE = path.join(SPEC_PACK, '.client-mutation-baseline.json')

/** Ranges of `try { … }` blocks that are followed by a `catch`. */
function guardedTryRanges(source) {
  const ranges = []
  const tryRe = /\btry\s*\{/g
  let m
  while ((m = tryRe.exec(source))) {
    const open = m.index + m[0].length - 1
    let depth = 0
    let i = open
    for (; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1
      else if (source[i] === '}') {
        depth -= 1
        if (depth === 0) break
      }
    }
    if (i >= source.length) continue
    // A `finally` with no `catch` is the exact defect — it restores the UI to
    // something that looks like success. Only a `catch` counts as guarded.
    if (/^\s*catch\b/.test(source.slice(i + 1, i + 40))) ranges.push([open, i])
  }
  return ranges
}
{
  const offenders = []
  for (const file of walk(workspacePath(ROOT, 'src'), '.jsx')) {
    const body = read(file)
    if (!/\bfrom\s+['"][^'"]*useApi['"]/.test(body)) continue
    const ranges = guardedTryRanges(body)
    const unguarded = []
    const callRe = /\bawait\s+api\(/g
    let m
    while ((m = callRe.exec(body))) {
      if (!ranges.some(([a, b]) => m.index > a && m.index < b)) {
        unguarded.push(body.slice(0, m.index).split('\n').length)
      }
    }
    if (unguarded.length) offenders.push({ key: rel(file), lines: unguarded })
  }
  offenders.sort((a, b) => a.key.localeCompare(b.key))
  const baseline = existsSync(API_CATCH_BASELINE) ? JSON.parse(read(API_CATCH_BASELINE)).files || [] : []
  const known = new Set(baseline)
  const introduced = offenders.filter((o) => !known.has(o.key))
  if (introduced.length) {
    add('critical', 'client-mutation', `${introduced.length} file(s) call the API with no catch`,
      introduced.map((o) => `${o.key} (line${o.lines.length > 1 ? 's' : ''} ${o.lines.join(', ')})`).join(' · '),
      introduced.map((o) => o.key),
      'Catch the rejection and show it — a mutation that cannot report its own failure reports success by saying nothing. ' +
      'Never widen .client-mutation-baseline.json to silence this')
  }
  const currentKeys = new Set(offenders.map((o) => o.key))
  const repaid = baseline.filter((f) => !currentKeys.has(f))
  if (repaid.length) {
    add('info', 'client-mutation', `${repaid.length} baseline file(s) now report their failures`, repaid.join(', '), [rel(API_CATCH_BASELINE)],
      'Remove them from .client-mutation-baseline.json so the ratchet keeps its ground')
  }
  const remaining = offenders.filter((o) => known.has(o.key))
  if (remaining.length) {
    add('info', 'client-mutation', `${remaining.length} file(s) still swallow a failed mutation (accepted debt)`,
      remaining.map((o) => `${o.key}:${o.lines.join('/')}`).join(' · '), [rel(API_CATCH_BASELINE)],
      'A silent failure is indistinguishable from success; the baseline may only shrink')
  }
}

// ---- Check 12: an id is a key — its subject may not move (id-stability) ----
// On 2026-08-20 PR #88 hit an id collision and resolved it by renumbering
// SDD-049 — a statement that had already merged to main — to SDD-050, taking
// SDD-049 for its own market-translation seam. AGENTS.md §18 forbids exactly
// that. The duplicate-id guard above could not see it: it catches two rows
// sharing a key, and a MOVED id is not a duplicate at any single moment. So the
// whole chain stayed green while tests/e2e/fr091-conversation-inbox.spec.js went
// on citing SDD-049 for a subject it had never been written against, and that
// stale reference was found by hand. It was the second occurrence — on
// 2026-08-15 a stale whole-file copy of the registry merged over main,
// repurposing FR-051 and SDD-026 and deleting fifteen other ids outright.
//
// The rules live in scripts/id-stability.mjs so the incident itself can be a
// regression test: a straight-line script that derives ROOT from its own
// location cannot be pointed at a fixture. This block only gathers the inputs.
//
// Top level with its own reader, NOT inside the Check-3 `else`: that block does
// not run when the graph is missing, and this check deliberately takes no
// dependency on docs/.doc-graph.json at all. The graph knows only
// FR/NFR/BR/SEC/SDD/FEAT, so a graph-backed check would ship blind to MI-RQ and
// RSK — which is precisely how this recurs.
const ID_LEDGER = path.join(SPEC_PACK, '.id-ledger.json')
{
  // Read defensively, in the house idiom: a missing file or key degrades to the
  // strictest state (nothing pinned), never the loosest.
  //
  // A CORRUPT ledger degrades the same way, and says so. Two branches each
  // declaring an id conflict in this file, and a conflict marker left in it threw
  // an uncaught SyntaxError out of the whole run — taking the other eleven checks
  // with it and leaving docs/.preflight-report.json stale, which is the one
  // outcome every check here exists to prevent.
  let ledger = {}
  if (existsSync(ID_LEDGER)) {
    try {
      ledger = JSON.parse(read(ID_LEDGER))
    } catch (e) {
      add('critical', 'id-stability', 'the id ledger could not be parsed', `${rel(ID_LEDGER)}: ${e.message}`, [rel(ID_LEDGER)],
        'Every id now reads as unpinned, so this run can tell you nothing about id stability. If a merge left conflict markers in it, ' +
          'resolve them by KEEPING BOTH sides of `ids` and `roster` — an entry never leaves this ledger (ADR-039 D9) — then run ' +
          'npm run docs:ids -- --write')
    }
  }
  const readDoc = (repoRelPath) => {
    const abs = workspacePath(ROOT, repoRelPath)
    return existsSync(abs) ? read(abs) : null
  }

  // Blast radius. Computed ONLY once something has already fired, so a healthy
  // tree pays nothing — and deliberately a plain text scan, because it has to
  // reach the reference sites the doc graph never reads: prisma/*.prisma,
  // supabase/**/*.sql, the traces-to cells of CURRENT registry rows, §2.4 prose,
  // charter prose. Every confirmed stale citation in this repository lives in one
  // of those. It REPORTS; it never decides whether a citation is wrong — that
  // comparison needs a model, and a gate that needs a model behaves differently
  // on two machines.
  let citationIndex = null
  const citersOf = (id) => {
    if (!citationIndex) {
      citationIndex = [
        ...walk(workspacePath(ROOT, 'src'), '.js'),
        ...walk(workspacePath(ROOT, 'src'), '.jsx'),
        ...walk(workspacePath(ROOT, 'tests'), '.js'),
        ...walk(workspacePath(ROOT, 'services', 'conversation-runtime', 'src'), '.js'),
        ...walk(workspacePath(ROOT, 'services', 'conversation-runtime', 'test'), '.js'),
        ...walk(workspacePath(ROOT, 'services', 'conversation-runtime', 'contracts'), '.json'),
        ...walk(workspacePath(ROOT, 'services', 'market-intelligence', 'src'), '.js'),
        ...walk(workspacePath(ROOT, 'services', 'market-intelligence', 'test'), '.js'),
        ...walk(workspacePath(ROOT, 'services', 'market-intelligence', 'contracts'), '.json'),
        ...walk(workspacePath(ROOT, 'prisma'), '.prisma'),
        ...walk(workspacePath(ROOT, 'supabase'), '.sql'),
        ...walk(workspacePath(ROOT, 'contracts'), '.json'),
        ...allDocs,
      ].map((f) => [rel(f), read(f)])
    }
    const re = new RegExp(`(?<![A-Za-z0-9-])${id}(?![0-9])`)
    return citationIndex.filter(([, body]) => re.test(body)).map(([p]) => p)
  }

  const namedFiles = [
    ...walk(workspacePath(ROOT, 'src'), '.js'),
    ...walk(workspacePath(ROOT, 'src'), '.jsx'),
    ...walk(workspacePath(ROOT, 'tests'), '.js'),
    ...walk(workspacePath(ROOT, 'services', 'conversation-runtime', 'src'), '.js'),
    ...walk(workspacePath(ROOT, 'services', 'conversation-runtime', 'test'), '.js'),
    ...walk(workspacePath(ROOT, 'services', 'conversation-runtime', 'contracts'), '.json'),
    ...walk(workspacePath(ROOT, 'services', 'market-intelligence', 'src'), '.js'),
    ...walk(workspacePath(ROOT, 'services', 'market-intelligence', 'test'), '.js'),
    ...walk(workspacePath(ROOT, 'services', 'market-intelligence', 'contracts'), '.json'),
    ...allDocs,
  ].map((f) => ({ path: rel(f), body: read(f) }))

  for (const f of evaluateIdStability({
    declared: canonicalizeDeclaredIdentities(collectDeclared(ROOT), canonicalRecordItems),
    ledger,
    readDoc,
    citersOf,
    namedFiles,
    ledgerPath: rel(ID_LEDGER),
  })) {
    add(f.severity, f.check, f.title, f.details, f.files, f.action)
  }
}

// ---- Check 13: the roadmap's evidence column must resolve (ratchet) -------
// ROADMAP.md declares itself `source_of_truth: true` and `live_document: true`,
// and the retained `/control/roadmap` surface reads it directly. Its `Source Section` column is
// the only pointer a reader has from a delivery claim to the artifact backing
// it, so a pointer at a file that does not exist is a claim nobody can falsify.
//
// On 2026-08-27 a row was given `../domains/knowledge/features/FR-113-entity-
// candidate-extraction.md` while that file existed only in a different branch,
// and the whole chain reported `dangling 0` and PASS. Check 2 above did not see
// it: that check matches markdown links, `[text](href)`, and these cells are
// bare paths. So the one file whose own frontmatter claims to be a source of
// truth was the one file whose references nothing resolved.
//
// What counts as a path (the predicate this check turns on):
//   A `;`-separated reference is a path claim if, after a trailing parenthetical
//   annotation is stripped, it contains `/`. That cleanly separates the two
//   populations already in the column: locations (`../domains/crm/features/
//   FR-078-....md`, `changes/ZV2-CR-005-....md`) from registry references
//   (`PRD-SDD 1.3`, `ADR-024`, `PRD-SDD FR-109..111`), which name an id or a
//   section rather than a file and are not checkable from the filesystem.
//
// The hybrid form `../domains/identity/features/FR-107 (PRD row)` was the one
// real judgement call. It is NOT treated as a legitimate non-path: the prefix is
// still a claim about where something lives, and exempting it would let any
// broken pointer be laundered by appending a parenthetical. The annotation is
// stripped and the path is checked. Both instances present when this check was
// written were repaired rather than baselined — FR-112's note exists under its
// full slug, and FR-107 has no note at all, so that cell became the registry
// reference it was really describing.
//
// Two resolution bases, deliberately: `docs/roadmap/` and `docs/`. The column
// genuinely mixes them — `../domains/...` is relative to the roadmap directory,
// `roadmap/PLAN-FR-045-....md` and `changes/ZV2-CR-005-....md` are relative to
// docs/ — and both forms name files that exist. Accepting either base can miss a
// path that resolves from the base its author did not mean; demanding one would
// report two correct pointers as broken, and a check that cries wolf on working
// links teaches people to "repair" them. A false negative here is recoverable; a
// false positive corrupts the thing being checked.
//
// A missing `.md` extension is accepted for the same reason: several cells omit
// it and still name a real file.
const ROADMAP = path.join(SPEC_PACK, 'roadmap', 'ROADMAP.md')
const ROADMAP_EVIDENCE_BASELINE = path.join(SPEC_PACK, '.roadmap-evidence-baseline.json')
if (existsSync(ROADMAP)) {
  const { broken, structural } = findBrokenEvidence({
    roadmapText: read(ROADMAP),
    exists: (repoRelPath) => existsSync(workspacePath(ROOT, repoRelPath)),
  })
  for (const s of structural) {
    add('warning', 'roadmap-evidence', s.title, rel(ROADMAP), [rel(ROADMAP)], s.action)
  }
  const baseline = existsSync(ROADMAP_EVIDENCE_BASELINE)
    ? JSON.parse(read(ROADMAP_EVIDENCE_BASELINE)).references || []
    : []
  const known = new Set(baseline)

  const introduced = broken.filter((b) => !known.has(b))
  if (introduced.length) {
    add('critical', 'roadmap-evidence', `${introduced.length} roadmap row(s) cite evidence that does not exist`, introduced.join(', '), [rel(ROADMAP)],
      'Point the Source Section at the real file, or cite the canonical record ID/path from registry/document-registry/index.json when no separate artifact backs the row — ' +
        'never widen .roadmap-evidence-baseline.json to silence this')
  }
  const repaid = baseline.filter((b) => !broken.includes(b))
  if (repaid.length) {
    add('info', 'roadmap-evidence', `${repaid.length} baseline reference(s) now resolve`, repaid.join(', '), [rel(ROADMAP_EVIDENCE_BASELINE)],
      'Remove them from .roadmap-evidence-baseline.json so the ratchet keeps its ground')
  }
  const remaining = broken.length - introduced.length
  if (remaining) {
    add('info', 'roadmap-evidence', `${remaining} roadmap reference(s) name a document that no longer exists (accepted debt)`, `baseline: ${rel(ROADMAP_EVIDENCE_BASELINE)}`, [rel(ROADMAP_EVIDENCE_BASELINE)],
      'Repoint or retire them; the baseline may only shrink')
  }
}

// ---- Check 14: a delivered requirement must have a roadmap row (ratchet) --
// Check 13 above verifies that a roadmap row's evidence resolves. It has no
// opinion about a row that was never written — and on 2026-08-28 that is exactly
// what happened: FR-114, FR-115 and FR-116 all merged, all with code and tests,
// and the roadmap carried rows for none of them. It went three stages behind
// `main` and nothing said so, including the check that had just been added to
// that same table. The gap was found by reading main after a merge.
//
// Every other guard failure recorded in this file was a guard reading the wrong
// *field*. This one reads the wrong *set*: a check over the rows that exist can
// never see the row that does not. The only fix for that class is a check
// starting from the other side, so this one begins with delivered requirements
// and asks which have no row, rather than beginning with rows and asking whether
// they are good.
//
// The two decisions worth knowing are in scripts/roadmap-coverage.mjs: ranges
// are expanded (without that, 22 of 32 findings would be false), and delivery is
// read from `implements` edges rather than from a status cell, because a ✅ is a
// claim someone typed while an edge is one the filesystem can retract.
//
// Depends on a fresh graph — run docs:graph before this.
const ROADMAP_COVERAGE_BASELINE = path.join(SPEC_PACK, '.roadmap-coverage-baseline.json')
if (existsSync(ROADMAP) && existsSync(GRAPH)) {
  const g = JSON.parse(read(GRAPH))
  const delivered = new Set(
    g.edges
      .filter((e) => e.type === 'implements' && /^req:FR-\d{3}$/.test(e.to))
      .map((e) => e.to.slice(4))
  )
  const uncovered = findUncoveredRequirements({ roadmapText: read(ROADMAP), delivered })
  const baseline = existsSync(ROADMAP_COVERAGE_BASELINE)
    ? JSON.parse(read(ROADMAP_COVERAGE_BASELINE)).requirements || []
    : []
  const known = new Set(baseline)

  const introduced = uncovered.filter((id) => !known.has(id))
  if (introduced.length) {
    add('critical', 'roadmap-coverage', `${introduced.length} delivered requirement(s) have no roadmap row`, introduced.join(', '), [rel(ROADMAP)],
      'Add a Backlog Items row under the owning phase — the roadmap is source_of_truth and /control/roadmap reads it, so a delivered requirement with no row understates what shipped. ' +
        'Never widen .roadmap-coverage-baseline.json to silence this')
  }
  const repaid = baseline.filter((id) => !uncovered.includes(id))
  if (repaid.length) {
    add('info', 'roadmap-coverage', `${repaid.length} baseline requirement(s) now have a roadmap row`, repaid.join(', '), [rel(ROADMAP_COVERAGE_BASELINE)],
      'Remove them from .roadmap-coverage-baseline.json so the ratchet keeps its ground')
  }
  const remaining = uncovered.length - introduced.length
  if (remaining) {
    add('info', 'roadmap-coverage', `${remaining} delivered requirement(s) carry no roadmap row (accepted debt)`, `baseline: ${rel(ROADMAP_COVERAGE_BASELINE)}`, [rel(ROADMAP_COVERAGE_BASELINE)],
      'Write their rows as their phases are revisited; the baseline may only shrink')
  }
}

// ---- Check 15: untracked documents under docs/ ---------------------------
// Every check above this one reads a set built from files git already knows
// about — the doc walk, the graph, the registries, the route scan. That is not
// an accident of implementation; it is what "the repository" means to all of
// them. So a document that was never `git add`ed is not merely unchecked: it is
// unrepresentable. There is no severity any other check could assign to it,
// because no other check has a slot for it to occupy.
//
// On 2026-08-30 four change requests — CR-002, CR-003, CR-004 and CR-005 —
// were found sitting in the working tree of the shared primary checkout,
// untracked, not ignored, absent from main. They had been written there
// directly by an agent outside this machine's session mesh. `govern` was green
// the whole time, preflight reported PASS, CI reported PASS, and the doc graph
// counted the same number of documents before and after they appeared. They
// were found by byte-comparing the primary's tree against `git archive`, which
// is to say: by a method no part of this repository runs.
//
// That is the same shape as every guard failure recorded above — the check is
// correct and its source cannot contain the failure — but with the sharpest
// possible source defect, because the tracked-file list excludes untracked
// files *by construction*. The only fix for that class is a check that starts
// from the other side, so this one asks git for what it is deliberately not
// looking at everywhere else.
//
// **This check cannot fire in CI, and that limitation is load-bearing.** A CI
// checkout is a clone of a commit; it has no untracked files, so this check
// passes there no matter what any working tree contains. That is not a reason
// to skip it — `govern` runs locally constantly, and local is where the
// condition exists at all — but it IS a reason to say so out loud, because a
// green pull request would otherwise be read as covering this. The sentence is
// in the finding's own `action` text, and on a CI runner the check emits a
// standalone `info` saying it is blind there, so the machine-readable report CI
// produces carries the disclaimer rather than a silent PASS. See
// scripts/untracked-docs.mjs for the wording and for why the severity is
// warning rather than critical, and why there is deliberately no baseline file.
//
// A failed git call is CRITICAL, not clean. `spawnSync` returns an empty stdout
// for a command that never ran, and an empty list from this check is otherwise
// indistinguishable from a healthy tree — which would be this very defect
// rebuilt inside its own remedy.
{
  const runGit = () => {
    const r = spawnSync('git', GIT_ARGS, { cwd: workspaceRoot(ROOT), encoding: 'utf8', windowsHide: true })
    if (r.error) return { ok: false, reason: `${r.error.message} (is git on PATH?)` }
    if (r.status !== 0) {
      return { ok: false, reason: `exited ${r.status}: ${(r.stderr || '').trim() || 'no stderr — is this a git repository?'}` }
    }
    return { ok: true, stdout: r.stdout }
  }
  for (const f of evaluateUntrackedDocs({ git: runGit, ci: Boolean(process.env.CI) })) {
    add(f.severity, f.check, f.title, f.details, f.files, f.action)
  }
}

// ---- Check 22: documents added against the merge base ------------------------
// ADR-118 amendments 1 to 3; redesign proposal section 7.2, checks D1 to D3. Findings are
// WARNING, except a doc-placement finding for a file added or renamed into a legacy home
// whose policy rule says enforce:"critical" (.agent/, agent/, .rwang-tasks/, .brain/plans/,
// docs/superpowers/, docs/roadmap/PLAN-*.md), which is CRITICAL. There is no baseline: only
// added/renamed files are examined, so existing files are never reported. A guard that
// cannot run is reported as NOT EVALUATED (warning under CI, info locally), never as a pass.
// See scripts/doc-added-files.mjs.
{
  const repoRoot = workspaceRoot(ROOT)
  const runGitAdded = (args) => {
    const r = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 })
    return r.error || r.status !== 0 ? { ok: false, stdout: '' } : { ok: true, stdout: r.stdout }
  }
  // Imported lazily: the guard reads tools/document-catalog.mjs and the kinds policy, which a
  // relocated or partial copy of scripts/ (the doc-links CLI test fixture) does not carry.
  // A guard that cannot load is info, never an error exit.
  try {
    const { evaluateAddedDocumentGuards } = await import('./doc-added-files.mjs')
    const { loadPolicy } = await import('../../../tools/document-catalog.mjs')
    const guards = evaluateAddedDocumentGuards({
      git: runGitAdded,
      baseRef: process.env.GITHUB_BASE_REF || '',
      policy: loadPolicy(repoRoot),
      read: (file) => { try { return readFileSync(path.join(repoRoot, file), 'utf8') } catch { return null } },
      exists: (file) => existsSync(path.join(repoRoot, file)),
    })
    for (const f of guards) add(f.severity, f.check, f.title, f.details, f.files, f.action)
  } catch (error) {
    add(process.env.CI ? 'warning' : 'info', 'doc-added-files', 'Added-document guards NOT EVALUATED (neither a pass nor a failure)', `The guard or the kinds policy could not be loaded: ${error.message}. The legacy-home CRITICAL guard did not run for this change.`, ['docs/governance/DOCUMENT-KINDS.json'], 'Restore tools/document-catalog.mjs and the kinds policy, then rerun npm run govern')
  }
}

// ---- Check 16: a table that does not render as the file says it does -----
// A blank line ENDS a GFM table. On 2026-08-30, while FR-129 was being declared,
// five tables in docs/PRD-SDD-v1.0.md were found to have been split by a single
// blank line since version 1.32.0 on 2026-08-14 — between FR-046/FR-047,
// NFR-009/NFR-010, BR-010/BR-011, SDD-024/SDD-025 and SEC-008/SEC-009, each at
// the boundary where a Phase 1 LINE batch appended rows after the break. Every
// row below each one — 82 FR rows among them — rendered as literal
// pipe-delimited text rather than as a table row, for sixteen days, in the
// registry this whole toolchain is built on. Repaired in PR #191.
//
// The reason nothing caught it is the reason this check exists. EVERY generator
// and check in scripts/ matches a registry row with a line-anchored regex —
// `^\| FR-\d+ \|` and its siblings — and none of them parses the table as a
// table. Those regexes match a row exactly as well when it is loose prose on the
// rendered page as when it is a table row, so a document whose tables do not
// render is, to all of them, byte-for-byte a document whose tables do. The doc
// graph counted the same ids, Appendix D traced the same requirements, id
// stability pinned the same anchors, and the page was broken the entire time.
//
// Same shape as Checks 13, 14 and 15: the check is right and its source cannot
// represent the failure. So the remedy has to be able to represent it, which
// dictates how scripts/table-integrity.mjs is written — it walks lines, tracks
// fenced code blocks, classifies separator rows and counts cells, and knows
// nothing about `FR-`, `NFR-` or any other family. A check that understood only
// registry-id rows would be blind to a split in any other table in the same
// file, which is precisely the narrowness that produced the defect.
//
// Severity is CRITICAL because the failure is silent, visual-only, permanent and
// invisible to every other check at any severity — see table-integrity.mjs for
// the full argument, for how cells are counted (GFM's way: only `\|` escapes),
// and for the one false positive the rule produced outside the registries and
// the fourth condition that resolved it.
//
// A blank line is not the only way to write a row that does not parse as
// intended, so this check asks the same question a second way: does every row
// have the same number of cells as its table's header? On 2026-08-30 three rows
// of docs/PRD-SDD-v1.0.md did not, one of them SDD-071 carrying a JavaScript
// `|| 0` inside a code span — GFM splits a row on its pipes BEFORE inline
// parsing, so that opened two cells and GFM then DISCARDED everything past the
// header width. Invisible for exactly the same reason as the split tables: a row
// with too many cells matches every line-anchored regex in scripts/ perfectly.
//
// Three shapes, and the severity follows what cmark-gfm actually does with each
// rather than a general dislike of ragged tables. A delimiter row that does not
// match its header means GFM does not recognize the block as a table AT ALL and
// the whole thing renders as literal text — CRITICAL. A row WIDER than the
// header has its excess cells discarded, so that text appears nowhere —
// CRITICAL. A row SHORTER than the header is padded with empty cells and renders
// correctly — INFO, because there is no defect on the page to gate on, and a
// CRITICAL with nothing behind it is a gate people learn to route around.
//
// Scope is the ledger's registry documents, read at runtime rather than
// hardcoded, PLUS every live .md under docs/ — the whole spec pack, swept by
// directory, minus docs/archive/ (cold store) and docs/v1-inherited/ (the
// ADR-024 tombstone), which preflight excludes from every live-tree check.
//
// The scope is that wide because narrowing it is what made the last two defects
// invisible. This check was first scoped to the registries — that is where the
// five known breaks were — and run over the whole docs tree it immediately found
// docs/appendices/A-api-spec.md, where two `GET` rows had been appended below the
// blank line that ended the Scope table in August 2026 and had been rendering as
// literal text ever since. Scoped to registries-plus-appendices, it then missed
// docs/SITEMAP-DOMAIN-NAV.md, whose business-binding table carries an
// eight-column header over a seven-column delimiter and therefore does not
// render as a table at all — a document that issues no ids and is not an
// appendix, and about as plainly "a document whose tables carry meaning" as this
// tree has. Both repaired in the same commit as the widening.
//
// A guard scoped to where the last failure happened will keep missing the next
// one. Measured before it was chosen: over the 227 live documents both rules
// together return eight findings, every one a real defect, none a false positive.
//
// Entries naming a `dir` (docs/decisions, docs/changes) are folders of ordinary
// prose rather than table documents and are still skipped; the check emits an
// info naming them, the directories it swept and the files it read, so the next
// reader gets this check's actual reach rather than the reach they assume.
{
  const LEDGER = path.join(SPEC_PACK, '.id-ledger.json')
  if (!existsSync(LEDGER)) {
    add('critical', 'table-integrity', 'could not determine which documents to check for split tables',
      'docs/.id-ledger.json is missing, so this check could not look — which is NOT the same as finding nothing',
      ['docs/.id-ledger.json'], 'Restore the ledger; it is written only by scripts/id-ledger.mjs (ADR-039)')
  } else {
    // Repo-relative POSIX paths, sorted, so the info line reads the same on
    // every platform and a new document joins the sweep with no edit here.
    //
    // The cold store and the ADR-024 tombstone are dropped HERE rather than
    // inside table-integrity.mjs: preflight already owns that exclusion for
    // every other check (see labDocs above), and two places deciding what counts
    // as a live document is two places that can disagree about it.
    const listMarkdown = (dir) =>
      walk(workspacePath(ROOT, dir), '.md')
        .filter((f) => !f.startsWith(V1_DIR) && !f.startsWith(ARCHIVE_DIR))
        .map((f) => rel(f))
        .sort()
    const scope = scopeFromLedger(read(LEDGER), { listMarkdown })
    if (scope.ok) {
      // A count and the roots, not 227 paths. The reach is the fact worth
      // recording; the enumeration was written when the scope was eight files
      // and became a wall of text the moment it was the one that mattered.
      add('info', 'table-integrity', `table integrity checked in ${scope.files.length} document(s)`,
        `swept whole: ${scope.sweptDirs.join(', ')} (minus docs/archive and docs/v1-inherited, as every live-tree ` +
          `check is) · registries named by the ledger and always read whichever way the sweep goes: ` +
          `${scope.registryFiles.join(', ')}`,
        ['docs/.id-ledger.json'], 'No action — recorded so this check\'s reach is visible rather than assumed')
    }
    for (const f of evaluateTableIntegrity({
      ledgerText: read(LEDGER),
      read: (p) => read(workspacePath(ROOT, p)),
      exists: (p) => existsSync(workspacePath(ROOT, p)),
      listMarkdown,
    })) {
      add(f.severity, f.check, f.title, f.details, f.files, f.action)
    }
  }
}

// ---- Check 17: one spelling for an audit event's entityType ---------------
// `AuditEvent.entityType` was written three ways at once: SCREAMING_SNAKE for
// about eighty percent of it, PascalCase for the identity and integration lanes
// ('ApiAccessKey', 'IntegrationConnection', 'PluginSession'), and a couple of
// others. One extraction round trip wrote ASSET_EVIDENCE and AssetExtractionJob
// in the same transaction path.
//
// It is not cosmetic. The audit console's filter list, its enum-shaped-value
// test and its underscore-to-space rendering all assume SCREAMING_SNAKE, so a
// PascalCase row renders raw and cannot be filtered for; anything grouping by
// entityType has to know every spelling or it silently drops rows. And an
// entityType is a category, not a model name — SNAPSHOT, STEP_UP and
// AGENT_ACTION name no model — so spelling it like its model is a rule that
// cannot cover its own vocabulary.
//
// Scope is drawn by whether the file writes audit events at all. Four other
// models carry a column with the same name (`RawExternalRecord`,
// `ExternalEntityRef`, `ExternalRef`, `FileLink`), and theirs are wire values
// like 'listing' and 'retail_price' that a rename here would break. A file that
// never calls `recordAudit` is not read by this check.
const AUDIT_ENTITY_SHAPE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/
{
  const sourceFiles = [
    ...walk(workspacePath(ROOT, 'src'), '.js'),
    ...walk(workspacePath(ROOT, 'src'), '.jsx'),
  ]
  const offenders = []
  for (const file of sourceFiles) {
    const source = read(file)
    if (!/\brecordAudit\b/.test(source)) continue
    // Comments quote the old spellings on purpose (the history is the reason);
    // only what the code actually writes counts.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    for (const m of code.matchAll(/entityType:\s*'([^']+)'/g)) {
      if (!AUDIT_ENTITY_SHAPE.test(m[1])) offenders.push({ file: rel(file), value: m[1] })
    }
    // The same value reached through a constant, which is how two of them hid.
    for (const m of code.matchAll(/\b[A-Z_]*ENTITY[A-Z_]*\s*=\s*'([^']+)'/g)) {
      if (!AUDIT_ENTITY_SHAPE.test(m[1])) offenders.push({ file: rel(file), value: m[1] })
    }
  }
  if (offenders.length) {
    add('critical', 'audit-entity-type', `${offenders.length} audit entityType value(s) are not SCREAMING_SNAKE_CASE`,
      offenders.map((o) => `${o.value} (${o.file})`).join(', '), [...new Set(offenders.map((o) => o.file))],
      'Rewrite the value in SCREAMING_SNAKE_CASE. The rule and its reasons are on `recordAudit` in ' +
      'src/modules/project-manager/application/audit.js. If the value is NOT an AuditEvent entityType — ' +
      'RawExternalRecord and the link models carry a column with the same name — then the file it lives in ' +
      'should not be calling recordAudit, and that is the thing to fix')
  } else {
    add('info', 'audit-entity-type', `audit entityType checked in ${sourceFiles.filter((f) => /\brecordAudit\b/.test(read(f))).length} file(s) that write audit events`,
      'every value is SCREAMING_SNAKE_CASE', [], 'No action — recorded so this check\'s reach is visible rather than assumed')
  }
}

// ---- Check 18: every production column has a migration (ratchet) ---------
// `RawExternalRecord.artifactId` sat in the schema for seven days with an
// index, a repository read, a unit suite and a real-database integration test,
// and no migration in either tree. The dev database is SQLite under `prisma db
// push`, so the column existed locally and every test passed; production
// Supabase is migrated only from supabase/migrations/*.sql, and no file there
// created it, so `GET /api/backup/export` — which selects every column of every
// snapshot model — failed on production from 2026-08-29 until someone read the
// error on 2026-09-05 (.brain/rca/2026-09-06-a-schema-column-with-no-migration.md).
//
// The anchor is deliberate and the wrong one is tempting. This does NOT compare
// prisma/schema.prisma to anything: that is the SQLite dev schema, its workflow
// is `db push`, and a field appearing there with no migration is the normal
// case — a check on it fires on every ordinary change and is muted within a
// week. It compares prisma/schema.postgres.prisma (generated; what production is
// supposed to match) against what supabase/migrations/*.sql actually create.
// Static, comment-stripped, no database, so it runs in CI. Presence only —
// types, defaults and indexes are out of scope on purpose (see the module).
//
// The baseline is the drift that already existed on the day the check landed
// (three whole models and eight Workstream columns) and may only shrink.
const SCHEMA_MIGRATION_BASELINE = path.join(SPEC_PACK, '.schema-migration-baseline.json')
{
  const postgresSchema = workspacePath(ROOT, 'prisma', 'schema.postgres.prisma')
  const migrationsDir = workspacePath(ROOT, 'supabase', 'migrations')
  if (!existsSync(postgresSchema) || !existsSync(migrationsDir)) {
    add('critical', 'schema-migration-drift', 'could not compare the production schema to its migrations',
      `${rel(postgresSchema)} or ${rel(migrationsDir)} is missing`, [rel(postgresSchema), rel(migrationsDir)],
      'Regenerate the Postgres schema with `npm run db:pg:schema`; the migrations directory is the production lineage and must exist')
  } else {
    const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
      .map((name) => ({ name, sql: read(path.join(migrationsDir, name)) }))
    const baseline = existsSync(SCHEMA_MIGRATION_BASELINE) ? JSON.parse(read(SCHEMA_MIGRATION_BASELINE)).columns || [] : []
    const drift = evaluateSchemaMigrationDrift({ schemaText: read(postgresSchema), migrations, baseline })
    if (drift.introduced.length) {
      add('critical', 'schema-migration-drift',
        `${drift.introduced.length} column(s) declared in the production schema are created by no migration`,
        drift.introduced.map((m) => m.key).join(', '), [rel(postgresSchema), rel(migrationsDir)],
        'Write an idempotent migration under supabase/migrations/ that creates the column (ALTER TABLE ... ADD COLUMN IF NOT EXISTS, ' +
        'or CREATE TABLE IF NOT EXISTS for a new model) — never widen .schema-migration-baseline.json to silence this. ' +
        'Production is migrated only from that directory; a column that exists only in the schema fails every query that selects it')
    }
    if (drift.repaid.length) {
      add('info', 'schema-migration-drift', `${drift.repaid.length} baseline column(s) now have a migration`,
        drift.repaid.join(', '), [rel(SCHEMA_MIGRATION_BASELINE)],
        'Remove them from .schema-migration-baseline.json so the ratchet keeps its ground')
    }
    if (drift.accepted.length) {
      add('info', 'schema-migration-drift', `${drift.accepted.length} declared column(s) have no migration (accepted debt)`,
        `baseline: ${rel(SCHEMA_MIGRATION_BASELINE)}; tables: ${[...new Set(drift.accepted.map((k) => k.split('.')[0]))].join(', ')}`,
        [rel(SCHEMA_MIGRATION_BASELINE)],
        'Write their migrations as their lanes are revisited; the baseline may only shrink')
    }
    if (!drift.introduced.length) {
      add('info', 'schema-migration-drift',
        `schema-migration drift checked: ${drift.checked.columns} column(s) across ${drift.checked.models} model(s) against ${drift.checked.migrations} migration(s)`,
        'every declared column outside the baseline is created by a migration', [],
        'No action — recorded so this check\'s reach is visible rather than assumed')
    }
  }
}

// ---- Check 20: one writer for the authority table (ratchet) ---------------
// ADR-077 D8 moved `Membership` into the identity charter and stated that "a
// preflight ratchet keeps `membership.create|update|delete` inside
// `src/modules/identity/`". The move happened, the charter changed, the
// services were rerouted — and the ratchet was never written. A decision record
// that cites an enforcement which does not exist is the exact defect the ADR's
// own RCA is about, one level up: there, a read filter stood in for a control
// nobody had built; here, a sentence did.
//
// The rule it enforces is not stylistic. `Membership` is the row `resolveViewer`
// reads to decide what anyone may see and own, and it had three writers in two
// lanes — which is why half the live grants in production carry no MEMBERSHIP
// audit event naming who created them, and why the lifecycle could not be
// repaired from inside one lane
// (.brain/rca/2026-09-12-a-grant-that-cannot-be-withdrawn.md).
//
// Prisma's own call shapes only: `.create`, `.createMany`, `.update`,
// `.updateMany`, `.upsert`, `.delete`, `.deleteMany` on a `membership`
// accessor, whether reached through `db`, `prisma` or a transaction client.
// Reads are untouched — any lane may ask who has access; only identity may
// change it.
//
// @spec ADR-077 D8, ADR-025 D3, BR-033
const MEMBERSHIP_WRITER_BASELINE = path.join(SPEC_PACK, '.membership-writer-baseline.json')
{
  const WRITE = /\bmembership\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/
  const OWNER = `${path.sep}modules${path.sep}identity${path.sep}`
  const offenders = []
  for (const file of walk(path.join(ROOT, 'src'), '.js').concat(walk(path.join(ROOT, 'src'), '.jsx'))) {
    if (file.includes(OWNER)) continue
    // Comments are stripped first: this file and several services *describe*
    // the rule, and a guard that fires on its own explanation teaches people to
    // delete the explanation (.brain/rca/2026-08-17-a-guard-that-teaches-a-workaround.md).
    const code = read(file).split('\n').map((line) => line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '')).join('\n')
    if (WRITE.test(code)) offenders.push(rel(file))
  }
  offenders.sort()

  const baseline = existsSync(MEMBERSHIP_WRITER_BASELINE)
    ? JSON.parse(read(MEMBERSHIP_WRITER_BASELINE)).files || []
    : []
  const known = new Set(baseline)
  const introduced = offenders.filter((f) => !known.has(f))
  if (introduced.length) {
    add('critical', 'membership-writer', `${introduced.length} file(s) outside identity write Membership`,
      introduced.join(', '), introduced,
      'Call grantBusinessMembership or the lifecycle services in src/modules/identity/ — never widen .membership-writer-baseline.json to silence this')
  }
  const repaid = baseline.filter((f) => !offenders.includes(f))
  if (repaid.length) {
    add('info', 'membership-writer', `${repaid.length} baseline file(s) no longer write Membership`, repaid.join(', '), [rel(MEMBERSHIP_WRITER_BASELINE)],
      'Remove them from .membership-writer-baseline.json so the ratchet keeps its ground')
  }
  const remaining = offenders.length - introduced.length
  if (remaining) {
    add('info', 'membership-writer', `${remaining} file(s) outside identity still write Membership (accepted debt)`,
      `baseline: ${rel(MEMBERSHIP_WRITER_BASELINE)}`, [rel(MEMBERSHIP_WRITER_BASELINE)],
      'Reroute them through identity; the baseline may only shrink')
  }
}

// ---- Check 21: edge-id-ambiguity -----------------------------------------
//
// `apps/edge` is scanned by doc-graph.mjs now, and an id written there binds to
// a root requirement only when it cannot mean anything else — root-declared and
// absent from Edge's own registry. Edge brought 46 ids from the repository it
// was imported out of (ADR-062), and the numbers overlap while the statements
// do not: Edge FR-004 is `send <template> --group <alias>`, Server FR-004 is
// Workstream CRUD.
//
// The skip is correct and it is also invisible, which is the part that needs a
// check. Without one, an annotation that reads like a claim about a root
// requirement silently contributes nothing, and nobody learns which ones. This
// reports the count rather than failing: these ids were minted years and a
// repository apart, ADR-039 forbids renumbering either side, and the fix for
// each is a deliberate act — declare the Edge id in the root registry under a
// new number, or accept it as Edge-scoped forever.
{
  const edgeGraph = workspacePath(ROOT, 'apps', 'edge', 'docs', '.doc-graph.json')
  const edgeSrc = workspacePath(ROOT, 'apps', 'edge', 'src')
  if (existsSync(edgeGraph) && existsSync(edgeSrc)) {
    const edgeOwn = new Set(
      JSON.parse(read(edgeGraph)).nodes.filter((n) => n.type === 'requirement').map((n) => n.id.slice(4)),
    )
    const rootDeclared = new Set(canonicalRecordItems
      .filter(({ record }) => record.family !== 'FEAT')
      .map(({ record }) => record.id))
    const ambiguous = new Map()
    // `walk` takes one extension, so the TypeScript sources Edge is written in
    // need their own passes rather than an array.
    const edgeFiles = ['.ts', '.tsx', '.js', '.jsx'].flatMap((ext) => walk(edgeSrc, ext))
    for (const file of edgeFiles) {
      for (const m of read(file).matchAll(/@req\s+([A-Z]+-\d+(?:\s*,\s*[A-Z]+-\d+)*)/g)) {
        for (const id of m[1].split(/\s*,\s*/)) {
          if (rootDeclared.has(id) && edgeOwn.has(id)) {
            ambiguous.set(id, (ambiguous.get(id) ?? 0) + 1)
          }
        }
      }
    }
    if (ambiguous.size) {
      const total = [...ambiguous.values()].reduce((sum, n) => sum + n, 0)
      const worst = [...ambiguous.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([id, n]) => `${id}×${n}`).join(', ')
      add('info', 'edge-id-ambiguity',
        `${total} @req annotation(s) in apps/edge name an id both registries declare, so they bind to neither`,
        `${ambiguous.size} distinct id(s): ${worst}`, ['apps/edge/src'],
        'Renumber in the ROOT registry and re-annotate, or leave Edge-scoped — never let one number carry two statements')
    }
  }
}

// ---- Check 19: a declared state that nothing writes (ratchet) -------------
// ADR-045 D3 declared `ACTIVE | PENDING | SUSPENDED | REVOKED` for Membership.
// FR-095 promised that suspension denies the next request. `resolve-viewer.js`
// and `authorization-context.js` both filtered on it. Every READER was built —
// and for four months no service assigned any value but the default, so an
// owner could not remove anyone's access and nothing in the repository said so
// (.brain/rca/2026-09-12-a-grant-that-cannot-be-withdrawn.md).
//
// Every other check here asks whether code is accounted for by a document. This
// one asks the inverse, which is the question that gap needed: whether a value
// the documents promise is reachable in code at all. A read filter over a
// column nothing writes passes review, passes tests, and does nothing.
//
// Deliberately crude, and that is the point — it greps for the value as a
// quoted string anywhere under src/. A service that computes a status name
// rather than naming it literally will be missed, which is a false negative we
// accept; the alternative is a dataflow analysis nobody maintains. What it
// catches is the shape that actually occurred: a vocabulary declared in
// enums.js that no file outside the registry ever mentions.
//
// @spec ADR-077 D7
const STATE_BASELINE = path.join(SPEC_PACK, '.unreachable-state-baseline.json')
{
  const enumsFile = path.join(ROOT, 'src/lib/validation/enums.js')
  if (existsSync(enumsFile)) {
    const enumsSrc = read(enumsFile)
    // `export const FOO_STATUSES = ['A', 'B']` — status vocabularies only. A
    // registry of roles or kinds is a different question: nothing branches on
    // the absence of one.
    const vocabularies = [...enumsSrc.matchAll(/export const ([A-Z0-9_]*STATUSES)\s*=\s*\[([^\]]*)\]/g)]
      .map(([, name, body]) => ({
        name,
        values: [...body.matchAll(/'([A-Z_]+)'/g)].map(([, v]) => v),
      }))
      .filter((v) => v.values.length)

    const sources = walk(path.join(ROOT, 'src'), '.js')
      .concat(walk(path.join(ROOT, 'src'), '.jsx'))
      .filter((f) => !f.includes(path.sep + 'validation' + path.sep))
    const corpus = sources.map((f) => read(f)).join('\n')

    const unreachable = []
    for (const vocabulary of vocabularies) {
      for (const value of vocabulary.values) {
        // A value is reachable when some file outside the registry names it as
        // a literal. Assignment versus comparison is not distinguished: a value
        // only ever compared against is still a value some branch depends on,
        // and the question here is whether the vocabulary is live at all.
        if (!new RegExp("['\"`]" + value + "['\"`]").test(corpus)) {
          unreachable.push(vocabulary.name + '.' + value)
        }
      }
    }

    const baseline = existsSync(STATE_BASELINE) ? JSON.parse(read(STATE_BASELINE)).states || [] : []
    const known = new Set(baseline)
    const introduced = unreachable.filter((v) => !known.has(v))
    if (introduced.length) {
      add('critical', 'unreachable-state', `${introduced.length} declared state(s) that no code names`,
        introduced.join(', '), [rel(enumsFile)],
        'Build the service that produces the value, or remove it from the vocabulary — never widen .unreachable-state-baseline.json to silence this')
    }
    const repaid = baseline.filter((v) => !unreachable.includes(v))
    if (repaid.length) {
      add('info', 'unreachable-state', `${repaid.length} baseline state(s) are now reachable`, repaid.join(', '), [rel(STATE_BASELINE)],
        'Remove them from .unreachable-state-baseline.json so the ratchet keeps its ground')
    }
    const remaining = unreachable.length - introduced.length
    if (remaining) {
      add('info', 'unreachable-state', `${remaining} declared state(s) are unreachable (accepted debt)`,
        `baseline: ${rel(STATE_BASELINE)}`, [rel(STATE_BASELINE)],
        'Build their writers as the requirements land; the baseline may only shrink')
    }
  }
}

// ---- Check 20: every write route must reach an audit writer (ratchet) -----
// CLAUDE.md: "Every write goes through a service in application/, which records
// an audit event." Coverage was never measured. This check lists every route
// exporting POST/PUT/PATCH/DELETE and asks whether the route, or a module it
// imports within two hops, writes an audit event (rules and known limits in
// scripts/audit-coverage.mjs). Reachability is not execution: a green result
// means "an audit writer is wired in", not "every branch audits".
//
// Exemptions (docs/.audit-coverage-exemptions.json) need a one-line reason each.
// The baseline (docs/.audit-coverage-baseline.json) is accepted debt and may
// only shrink.
//
// @req FR-014
// @spec SEC-003, SDD-095
{
  const { exemptions, baseline } = loadAuditCoverageFiles(SPEC_PACK)
  const result = classifyAuditCoverage({ root: ROOT, exemptions })
  const verdict = auditCoverageVerdict(result, baseline)
  const BASE = rel(path.join(SPEC_PACK, '.audit-coverage-baseline.json'))
  const EXEMPT = rel(path.join(SPEC_PACK, '.audit-coverage-exemptions.json'))
  if (verdict.introduced.length) {
    add('critical', 'audit-coverage', `${verdict.introduced.length} write route(s) reach no audit writer`, verdict.introduced.join(', '), verdict.introduced,
      'Record an audit event in the application service the route calls (recordAudit). If the route truly writes nothing, add it to .audit-coverage-exemptions.json with a reason — never to the baseline')
  }
  if (verdict.reasonless.length) {
    add('critical', 'audit-coverage', `${verdict.reasonless.length} audit-coverage exemption(s) carry no real reason`, verdict.reasonless.join(', '), [EXEMPT],
      'Write one line saying why the route needs no audit event')
  }
  if (verdict.staleExemptions.length) {
    add('critical', 'audit-coverage', `${verdict.staleExemptions.length} audit-coverage exemption(s) name no write route or are now detected as audited`, verdict.staleExemptions.join(', '), [EXEMPT],
      'Remove them so the exemption list keeps meaning what it says (a read-only route that only passes by an unrelated import should be marked "readOnly": true instead)')
  }
  if (verdict.readOnlyViolations.length) {
    add('critical', 'audit-coverage', `${verdict.readOnlyViolations.length} readOnly exemption(s) contain a write call in the route file`, verdict.readOnlyViolations.join(', '), [EXEMPT],
      'A route that writes must be audited, not marked readOnly: drop the marker and audit it in its service')
  }
  if (verdict.repaid.length) {
    add('critical', 'audit-coverage', `${verdict.repaid.length} baseline route(s) are now audited, exempt or gone`, verdict.repaid.join(', '), [BASE],
      'Remove them from .audit-coverage-baseline.json so the ratchet keeps its ground')
  }
  if (verdict.remaining.length) {
    add('info', 'audit-coverage', `${verdict.remaining.length} write route(s) reach no audit writer (accepted debt)`, `baseline: ${BASE}`, [BASE],
      'Audit each in its service; the baseline may only shrink')
  }
}

// ---- Output --------------------------------------------------------------
const counts = findings.reduce((a, f) => ({ ...a, [f.severity]: (a[f.severity] || 0) + 1 }), {})
const report = {
  version: '2.0.0',
  generated_by: 'scripts/doc-preflight.mjs (rwang:doc-preflight)',
  scanned: { docs: allDocs.length, routes: routes.length, test_files: testCount },
  summary: {
    critical: counts.critical || 0,
    warning: counts.warning || 0,
    info: counts.info || 0,
    overall: counts.critical ? 'CRITICAL' : counts.warning ? 'WARN' : 'PASS',
  },
  trust_hierarchy: 'Accepted decisions and source-owned contracts govern; canonical per-ID records govern requirement statements and lifecycle; code is implementation evidence; compatibility exports and generated views are not authoring authority. Conflicts remain explicit until reconciled.',
  findings,
}
writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')

console.log(`docs ${allDocs.length} · routes ${routes.length} · test files ${testCount}`)
console.log(`critical ${report.summary.critical} · warning ${report.summary.warning} · info ${report.summary.info} → ${report.summary.overall}`)
for (const f of findings) console.log(`  [${f.severity.toUpperCase()}] ${f.check}: ${f.title} — ${f.details}`)

if (process.argv.includes('--strict') && report.summary.critical > 0) process.exit(1)
