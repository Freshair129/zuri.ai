import { workspacePath, workspaceRoot, canonicalRelative } from './workspace-path.mjs'
// Domain implementation-readiness projection.
// The source of truth remains the live docs, graph, routes, contracts, schema
// and tests; this module only assembles a machine-readable status snapshot.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { classifyRequirements } from './capability-registry.mjs'
import { readDomainModelSource } from './domain-model-source.mjs'

export const STATUS_VALUES = [
  'verified',
  'partial',
  'planned',
  'blocked',
  'not_implemented',
  'not_applicable',
  'unknown',
]

export const CHECK_NAMES = [
  'ui',
  'httpApi',
  'mcp',
  'runtimeContract',
  'jsonSchema',
  'database',
  'authorization',
  'tests',
]

/**
 * @req FR-124 — the one place the readiness weighting is decided.
 *
 * OPEN QUESTION FOR THE OWNER — these three numbers are a policy choice, not a
 * derived fact. Nothing measures that a declared requirement is worth a fifth of
 * a delivered one, or that code and tests weigh the same; somebody picked 20/40/40
 * because it reads sensibly, and every percentage the Product Readiness dashboard
 * prints inherits that pick. It is stated here, once, and printed beside the
 * numbers in the UI and in the machine-readable snapshot, precisely so it stays a
 * decision an owner can overrule rather than a fact the product quietly asserts.
 * Changing a weight here changes every number on the dashboard and nothing else.
 *
 * The weights must total 100: `progressPercent` is published to a schema that
 * bounds it at 100, and the UI renders it as a progress bar.
 */
export const PROGRESS_METHODOLOGY = {
  version: '1.0',
  declarationWeight: 20,
  codeWeight: 40,
  testWeight: 40,
  featureRollup: 'Mean of the progress percentages of active feature requirements; superseded items are history only',
  domainRollup: 'Mean of unique active requirement progress percentages in primary-domain features; superseded items are excluded',
  readinessRule: 'Ready requires every underlying requirement to be verified and an explicit FEAT bundle to be live',
}

const WEIGHT_TOTAL = PROGRESS_METHODOLOGY.declarationWeight
  + PROGRESS_METHODOLOGY.codeWeight
  + PROGRESS_METHODOLOGY.testWeight
if (WEIGHT_TOTAL !== 100) {
  throw new Error(`PROGRESS_METHODOLOGY weights must total 100, got ${WEIGHT_TOTAL}`)
}

const MUTATING_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE']
const SOURCE_FILES = [
  'docs/PRD-SDD-v1.0.md',
  'docs/FEATURES.md',
  'docs/domains/*/CHARTER.md',
  'docs/domains/*/features/*.md',
  'docs/INTERFACE-INVENTORY.md',
  'docs/appendices/A-api-spec.md',
  'prisma/schema.prisma',
  'contracts/plan-envelope.schema.json',
  'src/app/**/route.js',
  'src/app/**/page.jsx',
  'src/modules/**/*.js',
  'tests/**/*.{test,spec}.js',
]

const readText = (root, relativePath) => {
  const file = workspacePath(root, relativePath)
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

const rel = (root, file) => canonicalRelative(root, file)

function walkFiles(dir, extensions, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (['node_modules', '.next', '.git', 'test-results', 'playwright-report', '.test-dbs'].includes(entry)) continue
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) walkFiles(full, extensions, out)
    else if (extensions.some((extension) => entry.endsWith(extension))) out.push(full)
  }
  return out
}

function normalizeStatus(status) {
  return STATUS_VALUES.includes(status) ? status : 'unknown'
}

function unique(values) {
  return [...new Set(values.filter(Boolean))].sort()
}

function gap(id, severity, summary, evidence = []) {
  return { id, severity, summary, ...(evidence.length ? { evidence: unique(evidence) } : {}) }
}

function check(status = 'unknown', evidence = [], gaps = [], details = undefined) {
  const result = {
    status: normalizeStatus(status),
    evidence: unique(evidence),
    gaps: gaps.map((item) => ({
      id: item.id,
      severity: item.severity,
      summary: item.summary,
      ...(item.evidence?.length ? { evidence: unique(item.evidence) } : {}),
    })),
  }
  if (details && Object.keys(details).length) result.details = details
  return result
}

/**
 * @req FR-211 — a registry statement's subject, short enough to list.
 *
 * PRD rows open with a subject and then explain it ("Inventory catalogue
 * identity (คลังสินค้า) — the Business-scoped catalogue…", "Platform Programme
 * Roadmap: `/control/roadmap` is…"), so the earliest ": " / " — " / ". " between
 * characters 12 and 140 is where the subject ends. Rows without one are cut at
 * a word boundary. Markdown emphasis and code ticks are dropped: the consumer
 * renders plain text. The full statement stays in the PRD, which is the source.
 */
export function shortRequirementTitle(label = '') {
  const plain = String(label).replace(/\*\*|~~|`/g, '').replace(/\s+/g, ' ').trim()
  const stops = [': ', ' — ', '. ']
    .map((stop) => plain.indexOf(stop))
    // A stop before character 12 is a label, not a subject ("Keyboard: palette…").
    .filter((index) => index >= 12 && index <= 140)
  if (stops.length) return plain.slice(0, Math.min(...stops)).trim()
  if (plain.length <= 140) return plain.replace(/[.;]$/, '')
  const cut = plain.slice(0, 140)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : 140).trim()}…`
}

function requirementStatus(requirement, code, tests) {
  if (requirement.declared === 'planned') return code.length ? 'partial' : 'planned'
  if (!code.length) return 'not_implemented'
  if (!tests.length) return 'partial'
  return 'verified'
}

function roundPercent(value) {
  return Math.round(value * 10) / 10
}

// @req FR-124 — one requirement's score, under the weighting declared above.
// `declared === 'planned'` forfeits the declaration share even when code exists,
// because a requirement nobody has admitted is in progress is not progress.
function requirementProgress(requirement) {
  return (requirement.declared === 'planned' ? 0 : PROGRESS_METHODOLOGY.declarationWeight)
    + (requirement.code.length ? PROGRESS_METHODOLOGY.codeWeight : 0)
    + (requirement.tests.length ? PROGRESS_METHODOLOGY.testWeight : 0)
}

function aggregateStatus(statuses, hasEvidence) {
  if (!hasEvidence) return 'not_applicable'
  const relevant = statuses.filter((status) => status !== 'not_applicable')
  if (relevant.includes('blocked')) return 'blocked'
  if (relevant.length && relevant.every((status) => status === 'planned')) return 'planned'
  if (relevant.some((status) => ['partial', 'planned', 'not_implemented', 'unknown'].includes(status))) return 'partial'
  return 'verified'
}

function domainCodeIds(domain, nodes, edges) {
  const modulePrefixes = (domain.modules || []).map((module) => `src/modules/${module}/`)
  const ownedCodeGlobs = domain.owns_code || []
  const ownsCodePath = (codePath) => ownedCodeGlobs.some((glob) => {
    const prefix = glob.replace(/\*\*$/, '').replace(/\/$/, '')
    return glob.endsWith('**') ? (codePath === prefix || codePath.startsWith(`${prefix}/`)) : codePath === prefix
  })
  const ownedRoutePaths = new Set(
    nodes
      .filter((node) => node.type === 'route')
      .filter((route) => edges.some((edge) => edge.type === 'owned_by' && edge.from === route.id && edge.to === domain.id))
      .map((route) => route.path),
  )
  return new Set(
    nodes
      .filter((node) => node.type === 'code_file')
      .filter((node) => {
        const sourcePath = node.path.replace(/^apps\/server\//, '')
        return modulePrefixes.some((prefix) => sourcePath.startsWith(prefix)) || ownedRoutePaths.has(node.path) || ownsCodePath(sourcePath)
      })
      .map((node) => node.id),
  )
}

function routeNodesForDomain(domain, nodes, edges) {
  const owned = new Set(
    edges.filter((edge) => edge.type === 'owned_by' && edge.to === domain.id).map((edge) => edge.from),
  )
  return nodes.filter((node) => node.type === 'route' && owned.has(node.id))
}

function requirementEvidence(domain, nodes, edges, featureRequirements, excludedRequirementIds = new Set()) {
  const reqById = new Map(nodes.filter((node) => node.type === 'requirement' && node.family === 'FR').map((node) => [node.id.slice(4), node]))
  const codeIds = domainCodeIds(domain, nodes, edges)
  const reqIds = new Set(featureRequirements.get(domain.id.slice('domain:'.length)) || [])

  for (const edge of edges) {
    if (edge.type !== 'implements' || !codeIds.has(edge.from) || !edge.to.startsWith('req:')) continue
    reqIds.add(edge.to.slice(4))
  }

  return [...reqIds]
    .filter((id) => reqById.has(id))
    .sort()
    .map((id) => {
      const requirement = reqById.get(id)
      const code = unique(
        edges
          .filter((edge) => edge.to === `req:${id}` && edge.type === 'implements' && codeIds.has(edge.from))
          .map((edge) => nodes.find((node) => node.id === edge.from)?.path),
      )
      const tests = unique(
        edges
          .filter((edge) => edge.to === `req:${id}` && edge.type === 'verifies')
          .map((edge) => nodes.find((node) => node.id === edge.from)?.path),
      )
      return {
        id,
        title: excludedRequirementIds.has(id)
          ? `[historical] ${shortRequirementTitle(requirement.label)}`
          : shortRequirementTitle(requirement.label),
        declared: requirement.declared,
        status: excludedRequirementIds.has(id)
          ? 'not_applicable'
          : requirementStatus(requirement, code, tests),
        code,
        tests,
      }
    })
}

function isSuperseded(node) {
  return node.status === 'superseded' || /^superseded\b/i.test(node.declared || '')
}

function supersededRequirementIds(nodes, edges) {
  const featureNodes = nodes.filter((node) => node.type === 'feature')
  const supersededFeatures = new Set(featureNodes.filter(isSuperseded).map((feature) => feature.id))
  const supersededMembers = new Set(
    edges
      .filter((edge) => edge.type === 'bundles' && supersededFeatures.has(edge.from))
      .map((edge) => edge.to.replace(/^req:/, '')),
  )
  const activeMembers = new Set(
    edges
      .filter((edge) => edge.type === 'bundles' && !supersededFeatures.has(edge.from))
      .map((edge) => edge.to.replace(/^req:/, '')),
  )
  const individuallySuperseded = new Set(
    nodes
      .filter((node) => node.type === 'requirement' && isSuperseded(node))
      .map((requirement) => requirement.id.slice(4)),
  )
  const excluded = new Set([...supersededMembers, ...individuallySuperseded])
  // A current Feature bundle remains the active owner for an FR whose own row
  // has not been superseded. Its current membership cannot revive a retired FR.
  for (const id of activeMembers) {
    if (!individuallySuperseded.has(id)) excluded.delete(id)
  }
  return excluded
}

/**
 * Every declared FR with its evidence, counted across the whole repository.
 *
 * @req FR-124 — deliberately a different denominator from `requirementEvidence`
 * above, which counts only the code a domain's charter owns. A feature is a
 * product statement, so its progress must count every file that implements it,
 * including files in another domain's lane. The two numbers can therefore differ
 * for the same FR — the global one is never smaller — and that is the intent, not
 * drift. Superseded FRs can remain visible as historical entries, but are marked
 * not applicable and excluded from the per-domain findings and roll-ups.
 */
function globalRequirementEvidence(nodes, edges, excludedRequirementIds = new Set()) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  return nodes
    .filter((node) => node.type === 'requirement' && node.family === 'FR')
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((requirement) => {
      const code = unique(
        edges
          .filter((edge) => edge.to === requirement.id && edge.type === 'implements')
          .map((edge) => nodeById.get(edge.from)?.path),
      )
      const tests = unique(
        edges
          .filter((edge) => edge.to === requirement.id && edge.type === 'verifies')
          .map((edge) => nodeById.get(edge.from)?.path),
      )
      const observation = {
        id: requirement.id.slice(4),
        title: requirement.label,
        declared: requirement.declared,
        code,
        tests,
      }
      return {
        ...observation,
        // Retired requirements may remain in a historical Feature's evidence,
        // but their old implementation state is not active readiness.
        status: excludedRequirementIds.has(observation.id)
          ? 'not_applicable'
          : requirementStatus(requirement, code, tests),
        progressPercent: excludedRequirementIds.has(observation.id)
          ? 0
          : requirementProgress(observation),
      }
    })
}

/**
 * Every declared NFR with the code that follows it and the tests that verify it.
 *
 * @req FR-211 — an NFR is a quality bar, not a feature, so no domain "owns" one;
 * it lands in a domain when that domain's own code carries it in `@spec` (graph
 * edge `follows`) or `@req` (`implements`). `domains` is that list, and an NFR no
 * domain code names keeps an empty list rather than being dropped — "declared,
 * followed nowhere" is itself the readiness answer. Status reuses the FR rule, so
 * the two families read the same way on one page.
 */
function nonFunctionalRequirementEvidence(nodes, edges) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const codeIdsByDomain = nodes
    .filter((node) => node.type === 'domain')
    .map((domain) => [domain.id.slice('domain:'.length), domainCodeIds(domain, nodes, edges)])
  return nodes
    .filter((node) => node.type === 'requirement' && node.family === 'NFR')
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((requirement) => {
      const codeEdges = edges.filter((edge) => edge.to === requirement.id && ['implements', 'follows'].includes(edge.type))
      const code = unique(codeEdges.map((edge) => nodeById.get(edge.from)?.path))
      const tests = unique(
        edges
          .filter((edge) => edge.to === requirement.id && edge.type === 'verifies')
          .map((edge) => nodeById.get(edge.from)?.path),
      )
      const domains = codeIdsByDomain
        .filter(([, codeIds]) => codeEdges.some((edge) => codeIds.has(edge.from)))
        .map(([name]) => name)
        .sort()
      return {
        id: requirement.id.slice(4),
        title: shortRequirementTitle(requirement.label),
        status: requirementStatus(requirement, code, tests),
        codeCount: code.length,
        testCount: tests.length,
        domains,
      }
    })
}

const READINESS_METADATA_BLOCK = /<!-- readiness-metadata:start -->\s*```json\s*([\s\S]*?)\s*```\s*<!-- readiness-metadata:end -->/

/**
 * @req FR-124 — read the hand-maintained presentation contract out of the FEAT
 * registry. Throwing here rather than returning `[]` is the point: the block
 * carries the one thing no generator can derive — what a Human can use the
 * feature for — so its absence is a missing answer, not an empty one.
 */
export function parseFeaturePresentation(root) {
  const source = readText(root, 'docs/FEATURES.md')
  const match = READINESS_METADATA_BLOCK.exec(source)
  if (!match) {
    throw new Error(
      'docs/FEATURES.md is missing the readiness presentation metadata block '
      + '(a ```json fence between <!-- readiness-metadata:start --> and <!-- readiness-metadata:end -->)',
    )
  }
  let rows
  try {
    rows = JSON.parse(match[1])
  } catch (error) {
    throw new Error(`docs/FEATURES.md readiness metadata is invalid JSON: ${error.message}`)
  }
  if (!Array.isArray(rows)) throw new Error('docs/FEATURES.md readiness metadata must be a JSON array')
  return rows
}

/**
 * Project each explicit Feature bundle and each Standalone FR once.
 * Schema 2.0 wire kinds remain bundle/requirement for compatibility (ADR-025 rev 3).
 *
 * @req FR-124 — a partial list is a wrong answer, so this never silently drops an
 * item or infers a domain. Missing, duplicated, unknown or use-case-less metadata
 * aborts generation and names the ids at fault.
 *
 * `presentation === null` means "this caller is not projecting features at all"
 * and is reachable only from a direct `buildDomainState` call that omits the
 * argument — the focused unit fixtures for the domain half. An actual array,
 * INCLUDING an empty one, is always validated in full. An earlier draft of this
 * function returned `[]` for an empty array, which meant a `readiness-metadata`
 * block containing `[]` disabled the whole guard and reported success: the check
 * was correct but its input could not express the failure it was checking for.
 */
function buildFeatureProjection({ nodes, edges, domains, presentation, requirements, excludedRequirementIds = new Set() }) {
  classifyRequirements(nodes, edges)
  if (presentation === null) return []

  const requirementById = new Map(requirements.map((requirement) => [requirement.id, requirement]))
  const bundleNodes = nodes.filter((node) => node.type === 'feature').sort((a, b) => a.id.localeCompare(b.id))
  const bundledRequirementIds = new Set()
  const candidates = bundleNodes.map((feature) => {
    const allRequirementIds = unique(
      edges
        .filter((edge) => edge.from === feature.id && edge.type === 'bundles')
        .map((edge) => edge.to.replace(/^req:/, '')),
    )
    for (const id of allRequirementIds) bundledRequirementIds.add(id)
    const activeRequirementIds = allRequirementIds.filter((id) => !excludedRequirementIds.has(id))
    // Keep mixed bundles' active projection limited to active IDs because
    // readiness consumers use requirementIds as their roll-up membership.
    // Retired members remain visible in domain requirement evidence as
    // historical/not_applicable rows for consumers that need provenance.
    // A current Feature with no active members belongs in historicalFeatures too;
    // keep its original IDs there so the schema and history view remain useful.
    const retiredFeature = isSuperseded(feature)
    const requirementIds = retiredFeature || activeRequirementIds.length === 0
      ? allRequirementIds
      : activeRequirementIds
    return {
      id: feature.id.replace(/^feat:/, ''),
      title: feature.label,
      kind: 'bundle',
      registryStatus: feature.declared,
      requirementIds,
    }
  })

  for (const requirement of requirements) {
    if (bundledRequirementIds.has(requirement.id)) continue
    candidates.push({
      id: requirement.id,
      title: excludedRequirementIds.has(requirement.id)
        ? `[historical] ${shortRequirementTitle(requirement.title)}`
        : requirement.title,
      kind: 'requirement',
      registryStatus: excludedRequirementIds.has(requirement.id)
        ? (/^superseded\b/i.test(requirement.declared || '') ? requirement.declared : 'superseded')
        : requirement.declared === 'planned' ? 'planned' : 'live',
      requirementIds: [requirement.id],
    })
  }
  candidates.sort((a, b) => a.id.localeCompare(b.id))

  const presentationById = new Map()
  for (const row of presentation) {
    if (!row || typeof row !== 'object') throw new Error('Every readiness metadata entry must be an object')
    if (!/^(FEAT|FR)-\d{3}$/.test(row.id || '')) throw new Error(`Invalid readiness metadata id: ${row.id || '(missing)'}`)
    if (presentationById.has(row.id)) throw new Error(`Duplicate readiness metadata for ${row.id}`)
    if (!domains[row.primaryDomain]) throw new Error(`${row.id} names unknown primary domain ${row.primaryDomain || '(missing)'}`)
    if (typeof row.useCase !== 'string' || !row.useCase.trim()) throw new Error(`${row.id} has no example use case`)
    presentationById.set(row.id, { primaryDomain: row.primaryDomain, useCase: row.useCase.trim() })
  }

  const expectedIds = new Set(candidates.map((candidate) => candidate.id))
  const missing = [...expectedIds].filter((id) => !presentationById.has(id))
  const extra = [...presentationById.keys()].filter((id) => !expectedIds.has(id))
  if (missing.length) {
    throw new Error(
      `Readiness metadata is missing projected features: ${missing.join(', ')}`
      + ' — add one { id, primaryDomain, useCase } row per id to the readiness-metadata block in docs/FEATURES.md',
    )
  }
  if (extra.length) {
    throw new Error(
      `Readiness metadata names non-projected features: ${extra.join(', ')}`
      + ' — an id is projected only as a FEAT row or as an FR that no FEAT row bundles',
    )
  }

  return candidates.map((candidate) => {
    const metadata = presentationById.get(candidate.id)
    const featureRequirements = candidate.requirementIds.map((id) => requirementById.get(id)).filter(Boolean)
    if (featureRequirements.length !== candidate.requirementIds.length) {
      const unknown = candidate.requirementIds.filter((id) => !requirementById.has(id))
      throw new Error(`${candidate.id} bundles unknown requirements: ${unknown.join(', ')}`)
    }
    const activeFeatureRequirements = featureRequirements.filter(
      (requirement) => !excludedRequirementIds.has(requirement.id),
    )
    const progressPercent = activeFeatureRequirements.length
      ? roundPercent(
        activeFeatureRequirements.reduce((sum, requirement) => sum + requirement.progressPercent, 0)
          / activeFeatureRequirements.length,
      )
      : 0
    const blockers = activeFeatureRequirements
      .filter((requirement) => requirement.status !== 'verified')
      .map((requirement) => `${requirement.id} is ${requirement.status}`)
    if (candidate.kind === 'bundle' && candidate.registryStatus !== 'live') {
      blockers.unshift(`${candidate.id} registry status is ${candidate.registryStatus}`)
    }
    if (!activeFeatureRequirements.length) blockers.unshift(`${candidate.id} has no active requirements`)
    const ready = blockers.length === 0
    const contributorDomains = Object.entries(domains)
      .filter(([, domain]) => domain.requirements.some((requirement) => candidate.requirementIds.includes(requirement.id)))
      .map(([name]) => name)
      .sort()
    return {
      ...candidate,
      primaryDomain: metadata.primaryDomain,
      contributorDomains,
      useCase: metadata.useCase,
      progressPercent,
      ready,
      readiness: ready ? 'ready' : 'not_ready',
      blockers,
      requirements: featureRequirements.map((requirement) => ({
        id: requirement.id,
        title: excludedRequirementIds.has(requirement.id)
          ? `[historical] ${shortRequirementTitle(requirement.title)}`
          : shortRequirementTitle(requirement.title),
        status: requirement.status,
        progressPercent: requirement.progressPercent,
        codeCount: requirement.code.length,
        testCount: requirement.tests.length,
      })),
      evidence: unique(featureRequirements.flatMap((requirement) => [...requirement.code, ...requirement.tests])),
    }
  })
}

function interfaceCheck(root, routes) {
  const pages = routes.filter((route) => route.kind === 'page')
  if (!pages.length) return check('not_applicable')

  const inventory = readText(root, 'docs/INTERFACE-INVENTORY.md')
  const missing = []
  const statuses = []
  for (const page of pages) {
    const row = inventory
      .split(/\r?\n/)
      .find((line) => line.startsWith('|') && line.split('|')[1]?.trim().replaceAll('`', '') === page.route)
    if (!row) {
      missing.push(page.route)
      continue
    }
    statuses.push(row.toLowerCase())
  }

  const evidence = ['docs/INTERFACE-INVENTORY.md']
  const gaps = []
  if (missing.length) gaps.push(gap('UI-INVENTORY-001', 'medium', 'UI route is not present in the interface inventory', missing))
  if (statuses.some((status) => /candidate|planned|deferred/.test(status))) {
    gaps.push(gap('UI-STATUS-001', 'medium', 'At least one owned UI surface is not marked implemented', pages.filter((page) => {
      const row = inventory.split(/\r?\n/).find((line) => line.startsWith('|') && line.split('|')[1]?.trim().replaceAll('`', '') === page.route)
      return row && /candidate|planned|deferred/i.test(row)
    }).map((page) => page.route)))
  }
  const status = missing.length || statuses.some((value) => /candidate|planned|deferred/.test(value))
    ? statuses.some((value) => /implemented/.test(value)) ? 'partial' : 'planned'
    : statuses.length === pages.length && statuses.every((value) => /implemented/.test(value)) ? 'verified' : 'unknown'
  return check(status, evidence, gaps, { routes: pages.length, inventoried: statuses.length, missing: missing.length })
}

function apiCheck(root, routes) {
  const apis = routes.filter((route) => route.kind === 'api')
  if (!apis.length) return check('not_applicable')

  const inventory = readText(root, 'docs/appendices/A-api-spec.md')
  const inventoryPaths = new Set(
    inventory
      .split(/\r?\n/)
      .filter((line) => line.startsWith('|'))
      .flatMap((line) => (line.split('|')[2] || '').replaceAll('`', '').split(',').map((value) => value.trim().split('?')[0]))
      .filter((value) => value.startsWith('/api/') || value.startsWith('/oauth/')),
  )
  const missingFromInventory = apis.filter((route) => !inventoryPaths.has(route.route))
  const openapi = readText(root, 'src/modules/project-manager/api-docs/openapi.js')
  const openApiPaths = unique([
    ...[...openapi.matchAll(/path:\s*['"]([^'"]+)['"]/g)].map((match) => match[1]),
    ...[...openapi.matchAll(/\[\s*['"](\/(?:api|oauth)\/[^'"]+)['"]/g)].map((match) => match[1]),
  ].map((value) => value.replace(/\{([^}]+)\}/g, '[$1]')))
  const missingFromOpenApi = apis.filter((route) => !openApiPaths.includes(route.route))
  const gaps = []
  if (missingFromInventory.length) gaps.push(gap('API-INVENTORY-001', 'high', 'API route is not present in Appendix A', missingFromInventory.map((route) => route.route)))
  if (missingFromOpenApi.length) gaps.push(gap('API-OPENAPI-001', 'high', 'API route is not represented in the machine-readable OpenAPI generator', missingFromOpenApi.map((route) => route.route)))
  const status = missingFromInventory.length || missingFromOpenApi.length ? 'partial' : 'verified'
  return check(status, ['docs/appendices/A-api-spec.md', 'src/modules/project-manager/api-docs/openapi.js'], gaps, {
    routes: apis.length,
    inventoried: apis.length - missingFromInventory.length,
    openApiPaths: openApiPaths.length,
    missingFromOpenApi: missingFromOpenApi.length,
  })
}

function declaredMcpContract(root, domain, featureDocs) {
  if (!domain.path) return []
  const contractSections = readText(root, domain.path).split(/^## /m)
    .filter((section) => /^[^\r\n]*contract\b/i.test(section))
  const charterDeclares = contractSections.some((section) => /\bMCP\b/i.test(section) && /\b(?:converge|accept|support|expose)\w*\b/i.test(section))
  if (!charterDeclares) return []
  const accepted = featureDocs.filter((doc) => /^feature:\s*FR-\d{3}\s*$/m.test(doc.body)
    && doc.body.split(/^## /m)
      .filter((section) => /^User stories and acceptance criteria\b/i.test(section))
      .some((section) => /^-\s+[^\r\n]*\b(?:accepts|supports|exposes)\b[^\r\n]*\bMCP\b/im.test(section)))
  return accepted.length ? [domain.path, ...accepted.map((doc) => doc.path)] : []
}

function mcpCheck(root, domain, featureDocs, requirements, nodes, edges) {
  const withoutComments = (body) => body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\r\n]*/gm, '$1')
  const methods = ['initialize', 'tools/list', 'tools/call']
  const codeIds = domainCodeIds(domain, nodes, edges)
  const requirementIds = new Set(requirements.map((requirement) => `req:${requirement.id}`))
  const ownsMcpFile = (filePath) => codeIds.has(`code:${filePath}`)
    || (domain.modules || []).some((module) => filePath.startsWith(`src/modules/${module}/`))
    || (domain.owns_code || []).some((glob) => filePath.startsWith(glob.replace(/\*\*$/, '')))
  const sharedMcpRequirement = (filePath) => edges.some((edge) =>
    edge.from === `code:${filePath}` && edge.type === 'implements' && requirementIds.has(edge.to))
  const mcpFiles = [
    ...walkFiles(workspacePath(root, 'src'), ['.js', '.mjs']),
    ...walkFiles(workspacePath(root, 'services'), ['.js', '.mjs']),
  ]
    .filter((file) => /mcp/i.test(file))
    .filter((file) => !/[\\/]tests?[\\/]|\.(?:test|spec)\./i.test(file))
    .filter((file) => {
      const source = withoutComments(readText(root, rel(root, file)))
      return methods.every((method) => new RegExp(`(?:\\.method\\s*(?:===?|!==?)\\s*|case\\s+)['"]${method}['"]`).test(source))
        || (/\/api\/mcp\/route\.js$/.test(rel(root, file)) && /transport\.handle/.test(source) && /export async function POST/.test(source))
    })
    .filter((file) => {
      const filePath = rel(root, file)
      return ownsMcpFile(filePath) || sharedMcpRequirement(filePath)
    })
  const protocolTests = [
    ...walkFiles(workspacePath(root, 'tests'), ['.js', '.jsx', '.mjs']),
    ...walkFiles(workspacePath(root, 'services'), ['.test.js', '.spec.js', '.test.mjs', '.spec.mjs']),
  ]
    .filter((file) => /mcp/i.test(file))
    .filter((file) => {
      const body = withoutComments(readText(root, rel(root, file)))
      return methods.every((method) => new RegExp(`\\bmethod\\s*:\\s*['"]${method}['"]`).test(body))
        && /\bexpect\s*\(/.test(body)
        && mcpFiles.some((implementation) => {
          const sourcePath = rel(root, implementation).replace(/^src\//, '@/').replace(/\.[^.]+$/, '')
          const relativePath = path.posix.relative(path.posix.dirname(rel(root, file)), rel(root, implementation)).replace(/\.[^.]+$/, '')
          const implementationRequirements = new Set(edges
            .filter((edge) => edge.from === `code:${rel(root, implementation)}` && edge.type === 'implements' && requirementIds.has(edge.to))
            .map((edge) => edge.to))
          const requirementProof = edges.some((edge) => edge.from === `test:${rel(root, file)}`
            && edge.type === 'verifies' && implementationRequirements.has(edge.to))
          const directProof = body.includes(sourcePath) || body.includes(sourcePath.replace(/^@\//, '')) || body.includes(relativePath)
          return requirementProof || (ownsMcpFile(rel(root, implementation)) && directProof)
        })
    })
  if (!mcpFiles.length) {
    const contractEvidence = declaredMcpContract(root, domain, featureDocs)
    if (!contractEvidence.length) return check('not_applicable')
    return check('not_implemented', contractEvidence,
      [gap('MCP-TRANSPORT-001', 'medium', 'Declared MCP intake channel has no domain adapter', contractEvidence)])
  }
  if (mcpFiles.length) {
    const evidence = [...mcpFiles, ...protocolTests].map((file) => rel(root, file))
    if (protocolTests.length) return check('verified', evidence)
    return check('partial', evidence, [gap('MCP-VERIFY-001', 'medium', 'MCP implementation exists but requires an explicit protocol test')])
  }
}

function runtimeContractCheck(root, requirements) {
  const planSchema = 'src/modules/project-manager/import/plan-schema.js'
  const hasPlanRuntime = existsSync(workspacePath(root, planSchema))
  const testEvidence = unique(requirements.flatMap((requirement) => requirement.tests))
  if (!requirements.length) return check('not_applicable')
  if (requirements.every((requirement) => requirement.status === 'verified')) return check('verified', [planSchema, 'docs/TRACE.md'])
  if (hasPlanRuntime && testEvidence.length) return check('partial', [planSchema, 'docs/TRACE.md'], [gap('CONTRACT-001', 'medium', 'At least one requirement in this domain is not fully code-and-test verified')])
  return check('unknown', [planSchema])
}

function jsonSchemaCheck(root, featureDocs) {
  const mentionsPlanSchema = featureDocs.some((doc) => /PlanEnvelope|JSON Schema|schema\.json/i.test(doc.body))
  if (!mentionsPlanSchema) return check('not_applicable')

  const schemaPath = workspacePath(root, 'contracts', 'plan-envelope.schema.json')
  if (!existsSync(schemaPath)) return check('not_implemented', ['contracts/plan-envelope.schema.json'], [gap('SCHEMA-001', 'high', 'The documented JSON Schema file is missing')])

  try {
    const schema = JSON.parse(readFileSync(schemaPath, 'utf8'))
    const ajv = new Ajv2020({ strict: true, allErrors: true })
    ajv.addSchema(schema, schema.$id || 'zuri://contracts/plan-envelope.schema.json')
    return check('verified', ['contracts/plan-envelope.schema.json'])
  } catch (error) {
    return check('blocked', ['contracts/plan-envelope.schema.json'], [gap('SCHEMA-002', 'high', 'JSON Schema does not compile under Ajv strict mode', ['contracts/plan-envelope.schema.json'])], { error: error.message })
  }
}

function databaseCheck(root, domain) {
  const models = domain.owns_models || []
  let source
  let presentModels
  try {
    ({ source, models: presentModels } = readDomainModelSource(root, domain.model_source))
  } catch (error) {
    return check('blocked', [domain.model_source || 'apps/server/prisma/schema.prisma'], [gap('DB-SOURCE-001', 'high', error.message)])
  }
  if (!models.length) return check('not_applicable')
  const missing = models.filter((model) => !presentModels.has(model))
  if (missing.length) return check('partial', [source], [gap('DB-001', 'high', 'Charter-owned model is not present in its model source', missing)], { models: models.length, present: models.length - missing.length })
  return check('verified', [source], [], { models: models.length, present: models.length })
}

function authorizationCheck(root, routes) {
  const apis = routes.filter((route) => route.kind === 'api')
  if (!apis.length) return check('not_applicable')

  let mutations = 0
  let guardedMutations = 0
  let reads = 0
  let unguardedReads = 0
  for (const route of apis) {
    const body = readText(root, route.path)
    const methods = [...body.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((match) => match[1])
    // @req FR-123 / ADR-052 — the plugin auth lifecycle routes authenticate
    // with a durable one-time code or opaque bearer rather than a browser
    // viewer, and capability discovery delegates to the service that then calls
    // resolveViewer itself. They are still server-owned authorization seams, so
    // counting them as viewer-less would understate the coverage this reports.
    const hasViewer = /resolveRequestViewer|requireTrusted|requireViewer|resolveViewer|getPluginCapabilities|exchangePluginAuthorizationCode|revokePluginToken/.test(body)
    // Public provider hooks use an explicit marker and a named receiving service:
    // their contract authenticates provider signatures instead of a browser viewer.
    const hasPublicProviderAuth = /@public-provider-endpoint/.test(body) && /receiveNotionWebhook\s*\(/.test(body)
    // FR-230 machine-only retention authenticates its deployment bearer before
    // any work. This exact route is covered by negative authentication tests.
    const hasMspRetentionAuth = route.route === '/api/agent/memory-retention'
      && /bearerMatches\(request.headers.get\('authorization'\), process.env.ZURI_MSP_RETENTION_SWEEP_TOKEN\)/.test(body)
    // Integration raw LINE's 401 path is covered by
    // tests/unit/raw-line-retention-sweep-route.test.js.
    const hasIntegrationRawRetentionAuth = route.route === '/api/integration/raw-retention-sweep'
      && body.includes("bearerMatches(request.headers.get('authorization'), process.env.ZURI_RETENTION_SWEEP_TOKEN)")
    // ADR-093 D5 / FR-245 archive expiry's 401 path is covered by
    // tests/unit/crm-archive-expiry-route.test.js.
    const hasCrmArchiveExpiryAuth = route.route === '/api/crm/archive-expiry'
      && body.includes("bearerMatches(request.headers.get('authorization'), process.env.ZURI_RETENTION_SWEEP_TOKEN)")
    // Agent trace's 401 path is covered by
    // tests/unit/agent-trace-retention-sweep-route.test.js.
    const hasAgentTraceRetentionAuth = route.route === '/api/agent/trace-retention-sweep'
      && body.includes("bearerMatches(request.headers.get('authorization'), process.env.ZURI_RETENTION_SWEEP_TOKEN)")
    // FR-318 / ADR-133: the public surface's contract holds no Tenant data and is
    // read without a credential, behind the operator's switch. Proven by
    // tests/integration/fr318-public-api.test.js.
    const isPublicContractRead = route.route === '/api/v1/openapi.json' && /publicApiEnabled\(\)/.test(body)
    for (const method of methods) {
      if (MUTATING_METHODS.includes(method)) {
        mutations += 1
        if (hasViewer || hasPublicProviderAuth || hasMspRetentionAuth || hasIntegrationRawRetentionAuth || hasCrmArchiveExpiryAuth || hasAgentTraceRetentionAuth) guardedMutations += 1
      }
      if (method === 'GET') {
        reads += 1
        if (!hasViewer && !isPublicContractRead) unguardedReads += 1
      }
    }
  }

  const evidence = ['docs/appendices/A-api-spec.md']
  const gaps = []
  if (guardedMutations < mutations) gaps.push(gap('AUTH-001', 'high', 'At least one mutating route lacks a recognizable viewer or provider authentication seam'))
  if (unguardedReads) gaps.push(gap('AUTH-002', 'medium', 'At least one read route lacks a recognizable request viewer seam'))
  const status = guardedMutations < mutations || unguardedReads ? 'partial' : mutations ? 'verified' : 'unknown'
  return check(status, evidence, gaps, { mutations, guardedMutations, reads, unguardedReads })
}

function testsCheck(requirements) {
  if (!requirements.length) return check('not_applicable')
  const statuses = requirements.map((requirement) => requirement.status)
  const evidence = unique(requirements.flatMap((requirement) => requirement.tests))
  if (statuses.every((status) => status === 'verified')) return check('verified', ['docs/TRACE.md'])
  if (statuses.every((status) => status === 'planned')) return check('planned', ['docs/TRACE.md'])
  return check('partial', ['docs/TRACE.md'], [gap('TEST-001', 'medium', 'At least one requirement lacks complete code-and-test evidence')])
}

function featureDocsForDomain(root, domainName) {
  const dir = workspacePath(root, 'docs', 'domains', domainName, 'features')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .map((file) => {
      const relativePath = `docs/domains/${domainName}/features/${file}`
      return { path: relativePath, body: readText(root, relativePath) }
    })
}

export function discoverFeatureRequirements(root) {
  const result = new Map()
  for (const domainDir of readdirSync(workspacePath(root, 'docs', 'domains'))) {
    const docs = featureDocsForDomain(root, domainDir)
    const ids = []
    for (const doc of docs) {
      const id = /^feature:\s*(FR-\d{3})/m.exec(doc.body)?.[1]
      if (id) ids.push(id)
    }
    result.set(domainDir, unique(ids))
  }
  return result
}

export function collectDomainObservations({ root, nodes, edges, featureRequirements = discoverFeatureRequirements(root), excludedRequirementIds = new Set() }) {
  const observations = {}
  for (const domain of nodes.filter((node) => node.type === 'domain')) {
    const domainName = domain.id.slice('domain:'.length)
    const routes = routeNodesForDomain(domain, nodes, edges)
    const featureDocs = featureDocsForDomain(root, domainName)
    const requirements = requirementEvidence(domain, nodes, edges, featureRequirements, excludedRequirementIds)
    const activeRequirements = requirements.filter((requirement) => !excludedRequirementIds.has(requirement.id))
    observations[domainName] = {
      checks: {
        ui: interfaceCheck(root, routes),
        httpApi: apiCheck(root, routes),
        mcp: mcpCheck(root, domain, featureDocs, activeRequirements, nodes, edges),
        runtimeContract: runtimeContractCheck(root, activeRequirements),
        jsonSchema: jsonSchemaCheck(root, featureDocs),
        database: databaseCheck(root, domain),
        authorization: authorizationCheck(root, routes),
        tests: testsCheck(activeRequirements),
      },
      evidence: unique([
        `docs/domains/${domainName}/CHARTER.md`,
        ...featureDocs.map((doc) => doc.path),
      ]),
      details: {
        routes: routes.length,
        apiRoutes: routes.filter((route) => route.kind === 'api').length,
        pageRoutes: routes.filter((route) => route.kind === 'page').length,
        ownedModels: domain.owns_models?.length || 0,
        featureNotes: featureDocs.length,
      },
    }
  }
  return observations
}

export function buildDomainState({ nodes, edges, featureRequirements = new Map(), observations = {}, featurePresentation = null }) {
  const domains = {}
  const allGaps = []
  const allStatuses = []
  const excludedRequirementIds = supersededRequirementIds(nodes, edges)

  for (const domain of nodes.filter((node) => node.type === 'domain').sort((a, b) => a.id.localeCompare(b.id))) {
    const name = domain.id.slice('domain:'.length)
    const requirements = requirementEvidence(domain, nodes, edges, featureRequirements, excludedRequirementIds)
    const requirementState = requirements.map(({ code, tests, ...requirement }) => ({
      ...requirement,
      codeCount: code.length,
      testCount: tests.length,
      ...(requirement.status !== 'verified' && (code.length || tests.length) ? { evidence: unique([...code, ...tests]) } : {}),
    }))
    const observed = observations[name] || {}
    const checks = {}
    for (const checkName of CHECK_NAMES) checks[checkName] = check('unknown')
    for (const [checkName, value] of Object.entries(observed.checks || {})) {
      if (CHECK_NAMES.includes(checkName)) checks[checkName] = check(value.status, value.evidence, value.gaps, value.details)
    }

    const domainGaps = []
    for (const [checkName, value] of Object.entries(checks)) {
      for (const item of value.gaps) {
        const normalized = { id: item.id, severity: item.severity, check: checkName, summary: item.summary, ...(item.evidence?.length ? { evidence: item.evidence } : {}) }
        domainGaps.push(normalized)
        allGaps.push({ domain: name, ...normalized })
      }
    }
    for (const requirement of requirements) {
      if (['planned', 'not_implemented', 'partial'].includes(requirement.status)) {
        const id = `REQ-${requirement.id}`
        const normalized = {
          id,
          severity: requirement.status === 'not_implemented' ? 'high' : 'medium',
          check: 'requirements',
          summary: `${requirement.id} is ${requirement.status}`,
          evidence: unique([...requirement.code, ...requirement.tests]),
        }
        domainGaps.push(normalized)
        allGaps.push({ domain: name, ...normalized })
      }
    }

    const status = aggregateStatus([...requirements.map((requirement) => requirement.status), ...Object.values(checks).map((value) => value.status)], Boolean(requirements.length || Object.keys(observed).length))
    const evidence = unique([...(observed.evidence || []), ...Object.values(checks).flatMap((value) => value.evidence)])
    domains[name] = {
      status,
      requirements: requirementState,
      checks,
      evidence,
      gaps: domainGaps,
      ...(observed.details ? { details: observed.details } : {}),
    }
    allStatuses.push(status)
  }

  // @req FR-124 — computed once and shared by the feature projection, the domain
  // roll-up and the overall block, so the three can never disagree about an FR.
  const globalRequirements = globalRequirementEvidence(nodes, edges, excludedRequirementIds)
  const activeRequirements = globalRequirements.filter((requirement) => !excludedRequirementIds.has(requirement.id))
  const projectedFeatures = buildFeatureProjection({
    nodes,
    edges,
    domains,
    presentation: featurePresentation,
    requirements: globalRequirements,
    excludedRequirementIds,
  })
  const isHistoricalProjection = (feature) => isSuperseded({ declared: feature.registryStatus })
    || (feature.requirementIds.length > 0 && feature.requirementIds.every((id) => excludedRequirementIds.has(id)))
  const features = projectedFeatures.filter((feature) => !isHistoricalProjection(feature))
  const historicalFeatures = projectedFeatures.filter(isHistoricalProjection)

  for (const [name, domain] of Object.entries(domains)) {
    const domainFeatures = features.filter((feature) => feature.primaryDomain === name)
    const requirementsById = new Map(
      domainFeatures.flatMap((feature) => feature.requirements).map((requirement) => [requirement.id, requirement]),
    )
    const domainRequirements = [...requirementsById.values()]
      .filter((requirement) => !excludedRequirementIds.has(requirement.id))
    domain.featureIds = domainFeatures.map((feature) => feature.id)
    domain.featureCount = domainFeatures.length
    domain.readyFeatureCount = domainFeatures.filter((feature) => feature.ready).length
    // `null`, not 0: a domain that owns no projected feature has no progress to
    // report, and printing 0% would read as "built nothing" rather than "nothing
    // is claimed here". The schema allows null for exactly this case.
    domain.progressPercent = domainRequirements.length
      ? roundPercent(domainRequirements.reduce((sum, requirement) => sum + requirement.progressPercent, 0) / domainRequirements.length)
      : null
  }

  const verifiedRequirementCount = activeRequirements.filter((requirement) => requirement.status === 'verified').length
  const progressPercent = activeRequirements.length
    ? roundPercent(activeRequirements.reduce((sum, requirement) => sum + requirement.progressPercent, 0) / activeRequirements.length)
    : 0

  return {
    schemaVersion: '2.0',
    generatedBy: 'scripts/domain-state.mjs',
    generatedFrom: [...SOURCE_FILES, ...unique(nodes.filter((node) => node.type === 'domain').map((node) => node.model_source))],
    statusVocabulary: STATUS_VALUES,
    progressMethodology: PROGRESS_METHODOLOGY,
    overall: {
      status: aggregateStatus(allStatuses, allStatuses.length > 0),
      domainCount: Object.keys(domains).length,
      featureCount: features.length,
      readyFeatureCount: features.filter((feature) => feature.ready).length,
      requirementCount: activeRequirements.length,
      verifiedRequirementCount,
      progressPercent,
      gapCount: allGaps.length,
      gaps: allGaps,
    },
    domains,
    features,
    historicalFeatures,
    nonFunctionalRequirements: nonFunctionalRequirementEvidence(nodes, edges),
  }
}

export function generateDomainState({ root, nodes, edges }) {
  const featureRequirements = discoverFeatureRequirements(root)
  const excludedRequirementIds = supersededRequirementIds(nodes, edges)
  const observations = collectDomainObservations({ root, nodes, edges, featureRequirements, excludedRequirementIds })
  // Always an array here — `parseFeaturePresentation` throws rather than
  // returning nothing — so the real generation path never takes the `null`
  // "not projecting features" branch that the unit fixtures use.
  const featurePresentation = parseFeaturePresentation(root)
  return buildDomainState({ nodes, edges, featureRequirements, observations, featurePresentation })
}
