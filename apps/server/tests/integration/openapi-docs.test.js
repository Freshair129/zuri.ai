import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { buildOpenApiDocument } from '@/modules/project-manager/api-docs/openapi'
import { zFeatureCreateInput, zFeaturePatchInput, zMutationReceipt } from '@/modules/project-manager/application/project-feature-service'
import { zSourceManifestEntry } from '@/modules/project-manager/application/governance-source-verifier'
import { zFeatureRecord } from '@/modules/project-manager/application/project-feature-read-model'
import { EXECUTION_MODES } from '@/lib/validation/enums'

// @req FR-019 — the published contract is generated from the schemas that
// actually validate requests, so drift is impossible by construction.

const doc = buildOpenApiDocument({ serverUrl: 'http://localhost:3100' })

// @req FR-292, FR-293 — discovery must not present gated recovery as activated.
it('inventories recovery paths with an explicit held activation boundary', () => {
  for (const [route, method] of [
    ['/api/files/{id}/recovery-operations', 'post'],
    ['/api/files/{id}/recovery-operations/{operationId}', 'get'],
    ['/api/files/{id}/recovery-operations/{operationId}/{action}', 'post'],
  ]) {
    expect(doc.paths[route]?.[method]?.['x-zuri-activation']).toBe('NOT_QUALIFIED')
    expect(doc.paths[route]?.[method]?.description).toContain('FR-293')
    if (method === 'post') expect(doc.paths[route][method].parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ in: 'header', name: 'X-Zuri-API-Write-CSRF', required: true }),
    ]))
  }
  const action = doc.paths['/api/files/{id}/recovery-operations/{operationId}/{action}'].post
  expect(Object.keys(action.requestBody.content).sort()).toEqual(['application/json', 'multipart/form-data'])
  expect(action.requestBody.content['multipart/form-data'].schema.required).toEqual(['descriptor', 'content'])
  expect(action.requestBody.description).toContain('descriptor before content')
})

// @req FR-293 — the PM-owned transfer workflow is explicit and TEST-admission-only.
it('inventories managed-blob transfer routes with the source-bound TEST gate', () => {
  for (const [route, method] of [
    ['/api/backup/transfers', 'get'],
    ['/api/backup/transfers/export', 'post'],
    ['/api/backup/transfers/preview', 'post'],
    ['/api/backup/transfers/{jobId}', 'get'],
    ['/api/backup/transfers/{jobId}/package', 'get'],
    ['/api/backup/transfers/{jobId}/confirm', 'post'],
    ['/api/backup/transfers/{jobId}/inspect', 'post'],
    ['/api/backup/transfers/{jobId}/abandon', 'post'],
  ]) {
    const operation = doc.paths[route]?.[method]
    expect(operation).toBeTruthy()
    expect(operation.security).toEqual([{ SessionAuth: [] }])
    expect(operation['x-zuri-contract']).toBe('compact-managed-blob-backup.v1')
    expect(operation['x-zuri-activation']).toBe('TEST_ADMISSION_ONLY')
    expect(operation.description).toContain('source-bound disposable TEST admission')
    if (method === 'post') expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ in: 'header', name: 'X-Zuri-API-Write-CSRF', required: true }),
    ]))
  }
  expect(doc.paths['/api/backup/transfers/{jobId}/confirm'].post.description)
    .toContain('leaves the generation NEEDS_ADMISSION')
  expect(doc.paths['/api/backup/transfers/export'].post.responses['202']).toBeTruthy()
  expect(doc.paths['/api/backup/transfers/{jobId}/confirm'].post.responses['202']).toBeTruthy()
  expect(doc.paths['/api/backup/transfers/export'].post.description).toContain('after durable job/attempt admission')
})

const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name)
    return entry.isDirectory() ? listFiles(absolute) : [absolute]
  })
}

function currentRouteInventory() {
  const root = path.resolve(__dirname, '../../src/app/api')
  const apiRoutes = listFiles(root)
    .filter((file) => path.basename(file) === 'route.js')
    .map((file) => {
      const relative = path.relative(root, path.dirname(file)).split(path.sep).join('/')
      const source = readFileSync(file, 'utf8')
      const methods = [...source.matchAll(/export\s+(?:(?:async\s+)?function\s+|const\s+)(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/g)].map(
        (match) => match[1]
      )
      return {
        path: `/api/${relative}`.replace(/\[([^\]]+)\]/g, '{$1}'),
        methods,
      }
    })
  // OAuth providers require an exact unprefixed callback URL, outside /api.
  return [...apiRoutes, { path: '/oauth/notion/callback', methods: ['GET'] }]
    .sort((left, right) => left.path.localeCompare(right.path))
}

const routeInventory = currentRouteInventory()

describe('OpenAPI document', () => {
  it('documents the scoped CRM Inbox analysis read without exposing raw provider output', () => {
    const operation = doc.paths['/api/crm/conversations/{id}/analysis']?.get
    expect(operation).toBeTruthy()
    expect(operation.security).toEqual([{ SessionAuth: [] }])
    expect(operation['x-zuri-contract']).toBe('crm-conversation-analysis-read/v1')
    expect(operation.parameters).toContainEqual(expect.objectContaining({ name: 'businessId', in: 'query', required: true }))
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '400', '401', '403', '404', '500'])
    expect(operation.description).toContain('omits raw analysis-provider output')
    expect(operation.description).toContain('does not add sibling-Business visibility')
  })

  it('documents human-submitted Agent mission intake as scoped PLANNED work only', () => {
    const operation = doc.paths['/api/work/agent-mission-submissions']?.post
    expect(operation).toBeTruthy()
    expect(operation.security).toEqual([{ SessionAuth: [] }])
    expect(operation['x-zuri-contract']).toBe('agent-mission-intake/v1')
    expect(operation.parameters).toContainEqual(expect.objectContaining({ name: 'X-CSRF-Token', in: 'header', required: true }))
    const body = operation.requestBody.content['application/json'].schema
    expect(body.additionalProperties).toBe(false)
    expect(body.required).toEqual(['missionId', 'expectedRevision', 'expectedDigest', 'workstreamId'])
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '400', '401', '403', '404', '409', '500', '503'])
    expect(operation.description).toContain('does not grant Agent execution, approval, or release authority')
  })

  it('documents the owner-only immutable Knowledge retry and its strict idempotency request', () => {
    const operation = doc.paths['/api/knowledge/ingestions/{runId}/replay']?.post
    expect(operation).toBeTruthy()
    expect(operation.security).toEqual([{ SessionAuth: [] }])
    expect(operation['x-zuri-contract']).toBe('knowledge-admission-replay/v1')
    const schema = operation.requestBody.content['application/json'].schema
    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(['idempotencyKey'])
    expect(schema.properties.idempotencyKey).toMatchObject({ type: 'string', minLength: 1, maxLength: 200 })
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '400', '401', '403', '404', '409', '500', '503'])
  })
  it('documents Knowledge Studio reads with session authorization and unavailable states', () => {
    const graph = doc.paths['/api/control/knowledge-studio/graph'].get
    const source = doc.paths['/api/control/knowledge-studio/document'].get
    expect(graph.security).toEqual([{ SessionAuth: [] }])
    expect(graph['x-zuri-contract']).toBe('knowledge-studio/v1')
    expect(Object.keys(graph.responses).sort()).toEqual(['200', '401', '403', '503'])
    expect(source.security).toEqual([{ SessionAuth: [] }])
    expect(source['x-zuri-contract']).toBe('knowledge-studio/v1')
    expect(Object.keys(source.responses).sort()).toEqual(['200', '401', '403', '404', '503'])
  })

  // @req FR-285 — the metadata must not promise unsupported config mutations.
  it('documents owner template administration, strict empty apply and refusal verbs', () => {
    const item = doc.paths['/api/businesses/{id}/agent-template']
    expect(item.get.security).toEqual([{ SessionAuth: [] }])
    expect(item.post.security).toEqual([{ SessionAuth: [] }])
    expect(item.post.requestBody.content['application/json'].schema.additionalProperties).toBe(false)
    expect(Object.keys(item.post.responses).sort()).toEqual(['200', '400', '401', '404', '409', '500', '503'])
    for (const method of ['patch', 'put', 'delete']) {
      expect(Object.keys(item[method].responses)).toEqual(['409'])
      expect(item[method].security).toEqual([])
      expect(item[method].requestBody).toBeUndefined()
    }
  })
  // @req FR-281, FR-282 — report credential must not become native authority.
  it('documents report intake with its dedicated bearer and commit/replay statuses', () => {
    const operation = doc.paths['/api/growth/external-marketing-reports'].post
    expect(operation.security).toEqual([{ MarketingReportBinding: [] }])
    expect(doc.components.securitySchemes.MarketingReportBinding).toMatchObject({ type: 'http', scheme: 'bearer' })
    expect(operation['x-zuri-contract']).toBe('zuri-marketing-report/0.1')
    expect(operation['x-maxBytes']).toBe(262144)
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '201', '401', '404', '409', '413', '415', '422', '503'])
    expect(Object.keys(doc.paths['/api/growth/external-marketing-reports'])).toEqual(['post'])
  })
  it('is a valid OpenAPI 3 document describing the intake surface', () => {
    expect(doc.openapi).toMatch(/^3\./)
    expect(doc.info.title).toContain('Enterprise Intake API')
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining(['/api/import/dry-run', '/api/import/commit', '/api/resolve'])
    )
    expect(doc.servers[0].url).toBe('http://localhost:3100')
  })

  it('covers every current API route handler in the repository', () => {
    const expectedPaths = routeInventory.map((route) => route.path).sort((left, right) => left.localeCompare(right))
    expect(Object.keys(doc.paths).sort((left, right) => left.localeCompare(right))).toEqual(expectedPaths)

    for (const route of routeInventory) {
      const pathItem = doc.paths[route.path]
      for (const method of route.methods) {
        const operation = pathItem[method.toLowerCase()]
        expect(operation, `${method} ${route.path} is missing from OpenAPI`).toBeTruthy()
        expect(operation.responses, `${method} ${route.path} has no responses`).toBeTruthy()
      }
    }
  })

  // @req FR-195 — every AccessInvite mutation is session-bound and carries the same CSRF header contract.
  it('documents the four AccessInvite routes with session-bound CSRF', () => {
    for (const [route, method] of [
      ['/api/access-invites', 'post'],
      ['/api/access-invites/accept', 'post'],
      ['/api/access-invites/decline', 'post'],
      ['/api/access-invites/{id}', 'delete'],
    ]) {
      const operation = doc.paths[route]?.[method]
      expect(operation).toBeTruthy()
      expect(operation.security).toEqual([{ SessionAuth: [] }])
      expect(operation.parameters).toContainEqual(expect.objectContaining({
        name: 'X-CSRF-Token', in: 'header', required: true,
      }))
      expect(operation.description).toContain('session-bound X-CSRF-Token')
      const expectedResponses = route === '/api/access-invites'
        ? ['200', '400', '401', '403', '404', '503']
        : method === 'delete'
          ? ['200', '401', '403', '404', '409', '503']
          : ['200', '400', '401', '403', '503']
      expect(Object.keys(operation.responses).sort()).toEqual(expectedResponses)
      expect(operation.responses['200'].description).toContain('AccessInvite')
      expect(operation.responses['401'].description).toContain('session')
      expect(operation.responses['403'].description).toContain('CSRF')
      expect(operation.responses['403'].description).toContain('CSRF_INVALID')
      expect(operation.responses['403'].description).toContain('Origin')
      expect(operation.responses['503'].description).toContain('CSRF')
      if (route === '/api/access-invites') {
        expect(operation.responses['400'].description).toContain('request')
        expect(operation.responses['404'].description).toContain('scope')
      } else if (method === 'delete') {
        expect(operation.responses['404'].description).toContain('scope')
        expect(operation.responses['409'].description).toContain('PENDING')
      } else {
        expect(operation.responses['400'].description).toContain('generic 400')
      }
    }
  })

  it('documents the default-off main-dev local Ollama owner routes with strict scoped contracts', () => {
    const models = doc.paths['/api/integration/local-ollama/models'].get
    const selection = doc.paths['/api/integration/local-ollama/selection'].post

    expect(models.operationId).toBe('listMainDevLocalOllamaModels')
    expect(models.security).toEqual([{ SessionAuth: [] }])
    expect(Object.keys(models.responses).sort()).toEqual(['200', '401', '404', '409', '503'])
    expect(models.responses['200'].content['application/json'].schema.$ref).toBe('#/components/schemas/LocalOllamaModelListResponse')
    expect(models.responses['404'].description).toContain('default-off')

    expect(selection.operationId).toBe('selectMainDevLocalOllamaModel')
    expect(selection.security).toEqual([{ SessionAuth: [] }])
    expect(selection.requestBody.required).toBe(true)
    expect(selection.requestBody.content['application/json'].schema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['modelId'],
      properties: { modelId: { type: 'string', pattern: expect.any(String) } },
    })
    expect(selection.requestBody.content['application/json'].schema.properties).not.toHaveProperty('businessId')
    expect(selection.requestBody.content['application/json'].schema.properties).not.toHaveProperty('accountId')
    expect(selection.requestBody.content['application/json'].schema.properties).not.toHaveProperty('endpoint')
    expect(Object.keys(selection.responses).sort()).toEqual(['200', '400', '401', '404', '409', '413', '503'])
    expect(selection.responses['200'].content['application/json'].schema.$ref).toBe('#/components/schemas/LocalOllamaSelectionResponse')

    for (const operation of [models, selection]) {
      for (const response of Object.values(operation.responses)) {
        expect(response.headers['Cache-Control'].schema.enum).toEqual(['no-store'])
      }
    }
  })

  it('labels generic inventory coverage without overwriting detailed intake contracts', () => {
    expect(doc['x-zuri-route-inventory']).toMatchObject({
      source: 'src/app/api/**/route.js plus explicit OAuth callbacks',
      // FR-315 and FR-316 add twelve shift paths with fourteen operations.
      // FR-302, FR-304, FR-305 add three GET paths (project approvals, project
      // activity, governance overview).
      // FR-301 adds the six POS screen-lock paths with eight operations.
      // FR-311..FR-314 add the eight restaurant floor paths with eleven operations.
      // FR-066/067's seven onboarding/invite routes — eight operations over
      // those seven paths since the owner roster GET joined the removal DELETE
      // on /api/workspace-memberships — plus FR-106's two
      // (the Enterprise API key mint and revoke) plus FR-108's two
      // (the ExecutionPlanBundle dry-run and commit) plus FR-120's one
      // (self-serve signup — the first public route that creates an identity
      // rather than consuming one) plus FR-123's five over four paths (the
      // plugin token/capabilities/revoke boundary, and authorize twice: GET
      // renders the consent screen, POST is the consent form's own submission
      // and the only operation in the family that mints — ADR-052 D4), plus
      // FR-137..140's nine evidence/intake/import/export/LINE paths, plus
      // FR-092's two (the Market Intelligence observation reader, GET only, and
      // the production translation trigger, POST only — the sole writer of
      // MarketObservation rows, owner-gated). FR-067's owner roster adds a GET to
      // the existing /api/workspace-memberships path (one more operation, no new
      // path). FR-022's one (the PDPA erasure trigger — POST only; the erasure has
      // no preview and leaves a redacted Customer behind). FR-038's Membership
      // attach adds one path and one operation (POST /api/platform/users/memberships);
      // FR-106's key listing adds a GET to the existing /api/platform/api-access-keys
      // path — one more operation, no new path. FR-142's liveness probe adds one
      // path and one operation (GET /api/health — unauthenticated, ADR-058) —
      // bringing the totals to:
      // FR-143/FR-144 add seven paths and eight operations: the credential
      // family (GET+POST on one path, DELETE on another), the four device job
      // operations, and the review surface read.
      // FR-146 adds two paths and four operations: the LINE OA Studio account
      // collection (GET list, POST connect) and item (GET read, PATCH versioned
      // action — archive is an action, never a DELETE). FR-151 adds the rich
      // menu collection and item the same way: two paths, four operations.
      // FR-152 adds the rich menu jobs path (GET, POST, PATCH) and the
      // rich-menu worker tick (POST): two paths, four operations.
      // FR-133/FR-135/FR-136 add eleven paths and fourteen operations: /api/assets/lookup (GET),
      // /api/assets/register (GET, POST), /api/assets/register/{id} (GET), the four
      // lifecycle POST routes (responsibility, relocate, allocate, return),
      // /api/assets/register/{id}/verify (POST),
      // /api/assets/register/{id}/depreciation (GET),
      // /api/assets/register/{id}/maintenance (GET, POST), and
      // /api/assets/register/{id}/dispose (GET, POST).
      // FR-153 adds the LIFF app registry collection and item: two paths, four
      // operations.
      // Marketing FR-159 Strategy and FR-158 PM handoff add three paths and five
      // operations.
      // Campaign FR-160 adds two paths and four operations.
      // FR-157 adds four Content paths and six scoped operations.
      // FR-154/FR-155 add the Inventory domain: eleven paths and twenty
      // operations — six catalogue collections (GET, POST each), the product
      // item (GET, PATCH), lots (GET, POST), the read-only serial-unit list
      // (GET), the ledger (GET, POST) and the stock summary (GET).
      // FR-156 adds recipes: the collection (GET, POST), the item (GET, PATCH)
      // and the atomic build (POST) — three paths, five operations. FR-161
      // adds Operations collection, Intake detail and Handoff detail — three
      // paths and five operations.
      // and the atomic build (POST) — three paths, five operations.
      // FR-161 adds sales tasks: the collection (GET, POST) and the item
      // (GET, PATCH) — two paths, four operations.
      // main carries FR-162 Operations (collection, intake detail, handoff
      // detail) at 184 paths / 252 operations. FR-166/FR-163 add commerce on
      // top: orders (GET, POST), the order item (GET, PATCH), its payments
      // (GET, POST), the payment item (GET, PATCH) and the revenue summary
      // (GET) — five paths, nine operations. FR-164/FR-165 add procurement on
      // top: suppliers (GET, POST), the supplier item (GET, PATCH), purchase
      // orders (GET, POST), the order item (GET, PATCH) and its receipts
      // (GET, POST) — five more paths and ten more operations (194 / 271).
      // FR-110 (ADR-067) adds the knowledge ingestion reporter surface: the
      // job read (GET) and the stage, gate and finish verbs (POST each) —
      // four paths, four operations. FR-110 (ADR-068) adds the pull tick
      // (POST /api/pipelines/knowledge/evidence/pull): one path, one operation.
      // FR-171 adds the owner-only read-only execution trace GET.
      // FR-169 adds the Business capability toggle (PATCH
      // /api/businesses/{id}/capabilities): one path, one operation.
      // FR-173 adds five knowledge admission/corpus paths and six operations.
      // FR-144 browser/Desktop pairing adds three POST paths.
      // FR-149 adds the Business-scoped terminal-failure read model
      // (GET /api/line-oa/jobs/failures): one path, one operation. It is a read
      // model behind the Studio's red failure count, never a retry verb — which
      // is why it adds a GET and nothing else.
      // FR-165 adds two receipt GETs.
      // FR-182 adds the SCM operations console: thirteen paths and
      // twenty-one operations — locations (GET, POST) and the location item
      // (GET, PATCH), the located-stock read (GET), the transfer (POST), both
      // work-order collections (GET, POST each) and items (GET, PATCH each),
      // reservations (GET, POST) and the reservation action (PATCH only — a
      // hold is never deleted and never read one row at a time), ATP (GET),
      // the shelf-life audit and its maintenance write (GET, POST) and
      // de-kitting (POST).
      // FR-184 adds three stocktake paths and three operations. FR-185 adds
      // four Marketing planning/projection paths and six operations. FR-186/183
      // add six paths and seven operations.
      // FR-190 adds the LINE transport reachability read: one path, one
      // operation (GET /api/line-oa/accounts/{id}/transport-health).
      // FR-097 adds identity link tokens and channel identity queries: three paths,
      // three operations (POST /api/identity/link-tokens, POST /api/identity/link-tokens/redeem, GET /api/identity/channel-identities).
      // FR-094/FR-095/FR-096 adds MFA and step-up authentication: four paths, five operations.
      // FR-191 adds the grant-withdrawal surface that had no route at all: two
      // paths, two operations (POST /api/platform/users/memberships/{id}/lifecycle,
      // which carries suspend, reinstate and revoke as one action parameter
      // because the three share every guard, and POST /api/platform/users/offboard).
      // FR-199 adds the access-review reads that had no route at all: two paths,
      // two operations (GET /api/platform/access-history, scoped by exactly one
      // of businessId/tenantId/personId, and GET
      // /api/platform/businesses/{businessId}/grants, the current-state roster).
      // 242 + 4 (MFA) + 2 (FR-191) + 2 (FR-199) + 2 (FR-193 write path) = 252;
      // 331 + 5 + 2 + 2 + 2 = 342. The FR-193 pair is POST
      // /api/people/employment and PATCH /api/people/employment/{employmentId}
      // — one operation each, because the three lifecycle transitions travel as
      // a named `action` on the PATCH rather than as three separate verbs.
      // FR-203/FR-204/FR-206/FR-207 (ADR-083 SKU governance) add five paths and
      // nine operations: GET /api/inventory/products/resolve, the identifier and
      // unit-conversion collections of a SKU (GET, POST, PATCH each — RETIRE is a
      // versioned action, never a DELETE), GET /api/inventory/catalog-hygiene and
      // GET /api/inventory/replenishment. 252 + 5 = 257; 342 + 9 = 351.
      // FR-208/FR-209 (ADR-084 catalogue intake) add six paths and seven
      // operations: the list (GET), preview and commit (POST each), one intake
      // (GET, PATCH — cancel is an action, never a DELETE), the workbook
      // template (GET) and the workbook upload (POST). 257 + 6 = 263; 351 + 7 = 358.
      // FR-218 (ADR-086 D5) adds one path and one operation: the bearer-authenticated
      // programme usage report (POST). 263 + 1 = 264; 358 + 1 = 359.
      // FR-220/FR-221 (ADR-087) add six paths and six operations: harness pairing
      // start, approve and poll (POST each), the operator device list (GET) and item
      // (PATCH), and the harness credential's whoami read (GET). 264 + 6 = 270; 359 + 6 = 365.
      // FR-223/FR-224 (ADR-089) add three paths and three operations: credential
      // rotate, revoke and validate under /api/line-oa/connections/{id} (POST each).
      // 270 + 3 = 273; 365 + 3 = 368.
      // FR-236 (ADR-090 D6) adds three paths and five operations: the candidate
      // list/draft collection (GET, POST), one candidate (GET, PATCH) and the
      // audited APPROVE/REJECT decision (POST). 273 + 3 = 276; 368 + 5 = 373.
      // FR-233 (ADR-091 D5) adds two paths and two operations: conversation
      // search (GET) and per-account follow/unfollow event counts (GET).
      // 276 + 2 = 278; 373 + 2 = 375.
      // FR-237 (ADR-090 D7) adds one path and one operation: the gap report
      // (GET). 278 + 1 = 279; 375 + 1 = 376.
      // FR-236's per-Business toggle (ADR-090 D6, TASK-ZAI-099) adds one path
      // and one operation: the knowledge-candidates-toggle route (PATCH
      // only). 279 + 1 = 280; 376 + 1 = 377.
      // FR-230 (ADR-091 D1, D2) adds one more path and one more operation: the
      // retention sweep's scheduled entry point (POST). 280 + 1 = 281; 377 + 1 = 378.
      // FR-245 (ADR-093 D7, TASK-ZAI-112) adds one more path and one more
      // operation: the chat evidence archive's one retrieval path (POST).
      // 283 + 1 = 284; 380 + 1 = 381.
      // FR-247 (ADR-095 D1) adds two paths and two operations: the error
      // event list (GET) and the resolve action (PATCH). 284 + 2 = 286;
      // 381 + 2 = 383.
      // FR-248, FR-249 (ADR-095 D2, D3) add two paths and three operations:
      // the usage breakdown (GET) and recording one's own usage (POST) share
      // a path, plus the deployment-authenticated rollup (POST) on its own
      // path. 286 + 2 = 288; 383 + 3 = 386.
      // SEC-034 (ADR-093 D6, TASK-ZAI-113) adds one more path and one more
      // operation: the legal-hold recording path (POST). 288 + 1 = 289;
      // 386 + 1 = 387.
      // FR-251 adds one read-only Project Domain-view path and GET operation.
      // FR-252 adds the Identity API-write CSRF issuer (GET only).
      // Negotiated Edge v2 adds two scoped context/tool paths and operations.
      // Pricing adds six paths/seven operations; retain the live CRM legal-hold route.
      // FR-215 (ADR-085 D5) adds the Business-scoped pipeline health read
      // model: one path and one GET operation over the owning-domain ports.
      // Current composed inventory is 316 paths and 420 operations.
      // ADR-119 removes the three customer-import-review paths (three operations).
      // FR-254 adds six Console paths and seven operations, including GET on
      // the existing source path.
      // The branch's FR-215 pipeline-health route remains in the composition.
      // FR-094/FR-095 adds WebAuthn Passkeys: six paths, seven operations.
      // TASK-ZAI-053 adds six supplier cost-sheet paths and six operations.
      // FR-187 added the catalog upload path; ADR-119 removed it again (one path, POST only).
      // FR-069 adds the optional meeting intake boundary: one identity
      // binding path and two PlanEnvelope convergence paths. FR-069/FR-070
      // add the PM-owned execution trace resource and replay command.
      // binding path and two PlanEnvelope convergence paths — three paths,
      // three operations (one method each, all POST). 326 + 3 = 329;
      // 432 + 3 = 435. FR-069/FR-070 add the PM-owned execution trace
      // resource and replay command: two more paths and operations.
      // 329 + 2 = 331; 435 + 2 = 437.
      // FR-268 (ADR-101) adds Business Key Results: create-under-goal, patch
      // (archive is a status patch, never a DELETE) and weekly check-in —
      // three paths, three operations (one method each). 331 + 3 = 334;
      // 437 + 3 = 440.
      // FR-272 adds the scoped approval inbox and reviewer decision path:
      // two paths and two operations. 334 + 2 = 336; 440 + 2 = 442.
      // ADR-108 D4 adds the Market façade (337 paths / 444 operations).
      // ADR-109 adds five Notion paths and five single-method operations (342 / 449).
      // ADR-110 retires 20 Edge, harness, and legacy paths (23 operations), and
      // ADR-106/SDD-110 adds the Conversation Runtime Core path with GET + POST:
      // 342 - 20 + 1 = 323 paths; 449 - 23 + 2 = 428 operations.
      // FR-275 adds five Marketing Insights GET paths: 323 + 5 = 328; 428 + 5 = 433.
      // ADR-111 D5 adds the SCM service's private core façade: one dynamic
      // path, POST only. 328 + 1 = 329 paths; 433 + 1 = 434 operations.
      // FR-022 (ADR-093 1.2.0) adds the retention-consent record and revoke
      // paths, POST each: 329 + 2 = 331; 434 + 2 = 436.
      // FR-278 adds the read-only executive sales dashboard: one path and GET.
      // 331 + 1 = 332 paths; 436 + 1 = 437 operations.
      // FR-269 adds KPI create, patch and observation append endpoints.
      // The route inventory includes one additional explicit callback path:
      // 333 + 3 = 336 paths; 438 + 3 = 441 operations.
      // FR-270 adds seven owner-scoped WIG, lead-measure, value, commitment,
      // and session-step paths, each with one explicit mutation operation:
      // 336 + 7 = 343 paths; 441 + 7 = 448 operations.
      // FR-285 adds one path and five operations, including three refusals.
      // FR-026 adds the authenticated Agent approval queue and decision paths.
      // Baseline plus current routes after retiring Mission Control and worker
      // observability: 350 paths / 459 operations. FR-001 adds PATCH and DELETE
      // to /api/scope without adding another path: 459 + 2 = 461 operations.
      // FR-291 adds the v2 Conversation Runtime contract path (GET + POST)
      // and explicit owner-managed stock-disclosure grant (POST):
      // FR-079/FR-080 add the default-off local Ollama model inventory and
      // selection routes: two paths and two operations.
// FR-230 retention and FR-235 product disclosure compose with prior inventory.
      // 352 + 2 = 354 paths; 464 + 2 = 466 operations.
      // FR-235 adds owner-only product disclosure GET/POST on one path.
      // OR3 adds three gated paths/operations to the current Office inventory.
      // FR-293 adds seven transfer paths plus the actor-bound job recovery list.
      // FR-230 adds the Integration raw-record and Agent trace retention sweeps;
      // FR-245 adds the CRM archive-expiry trigger: three paths and operations.
      // FR-195 adds four AccessInvite paths and operations: 376 + 4 = 380.
      // ADR-124 adds POST /api/auth/logout-all: one path and operation.
      // FR-019 adds GET /api/docs/reference (the readable HTML page): 377 + 1 = 378.
      // FR-142 adds GET /api/health/deep (bearer-gated deep health): 378 + 1 = 379.
      // FR-298 adds GET /api/tenant/export (OWNER-only Tenant data export): 380 + 1 = 381.
      // FR-308/FR-309/FR-310 add nineteen paths and twenty-five operations (preset,
      // booking and the three queue-display routes): 390 + 19 = 409.
      // FR-315/FR-316 add twelve paths: 409 + 12 = 421.
      // plus the eight restaurant floor paths (FR-311..FR-314): 429.
      // FR-316 clock PIN adds eight paths: 429 + 8 = 437; nine operations: 563 + 9 = 572.
      pathCount: 437,
      // FR-085 adds release GET on existing /api/work/{id}; no new path.
      // FR-133/FR-135 add GET to the existing /api/assets/intakes path (the
      // Register page's ready-intake list): one operation, no new path.
      // 494 + 6 (the /api/unknown-route fallback: GET POST PUT PATCH DELETE OPTIONS) = 500; +1 (GET /api/health/deep) = 501; +1 (GET /api/tenant/export) = 502.
      // +25 (FR-308/FR-309/FR-310) = 538.
      // +14 (FR-315/FR-316) = 552.
      // +11 (the restaurant floor) = 563.
      operationCount: 572,
    })
    expect(doc.paths['/api/display/pair'].post.security).toEqual([])
    expect(doc.paths['/api/clock/punch'].post.security).toEqual([])
    expect(doc.paths['/api/shifts/clock-codes'].post.security).not.toEqual([])
    expect(doc.paths['/api/booking/reservations'].post.security).not.toEqual([])
    const archiveExpiry = doc.paths['/api/crm/archive-expiry'].post
    expect(archiveExpiry.security).toEqual([{ RetentionSweepOperator: [] }])
    expect(archiveExpiry['x-zuri-contract']).toBe('chat-evidence-archive-expiry/v1')
    expect(archiveExpiry.requestBody).toBeUndefined()
    expect(archiveExpiry.responses['200'].content['application/json'].schema.required).toEqual(['counts', 'alreadyRanToday'])
    expect(archiveExpiry.description).toContain('format-4 retirement file')
    expect(doc.paths['/api/growth/line-sales'].get).toBeTruthy()
    expect(doc.paths['/api/agent/memory-retention'].post.security).toEqual([{ MspRetentionOperator: [] }])
    expect(doc.paths['/api/agent/memory-retention'].post.requestBody.required).toBe(false)
    const approvalQueue = doc.paths['/api/agent/approval-requests'].get
    const approvalDecision = doc.paths['/api/agent/approval-requests/{id}/decision'].post
    expect(approvalQueue.security).toEqual([{ SessionAuth: [] }])
    expect(approvalDecision.security).toEqual([{ SessionAuth: [] }])
    expect(approvalDecision.parameters).toContainEqual(expect.objectContaining({
      name: 'X-CSRF-Token',
      in: 'header',
      required: true,
    }))
    expect(approvalDecision.description).toMatch(/Origin matching the configured application origin/)
    for (const operation of [approvalQueue, approvalDecision]) {
      expect(operation.responses).toHaveProperty('400')
      expect(operation.responses).toHaveProperty('401')
      expect(operation.responses).toHaveProperty('403')
      expect(operation.responses).toHaveProperty('404')
      expect(operation.responses).toHaveProperty('409')
      expect(operation.responses).toHaveProperty('503')
    }
    expect(doc.paths['/api/milestones'].get['x-zuri-contract']).toBe('route-inventory')
    expect(doc.paths['/api/projects'].get['x-zuri-contract']).toBe('customer-surface/v1')
    expect(doc.paths['/api/import/dry-run'].post.requestBody).toBeTruthy()
    expect(doc.paths['/api/import/dry-run'].post['x-zuri-contract']).toBeUndefined()
    expect(doc.paths['/api/assets/intakes/validate'].post.requestBody).toBeTruthy()
    expect(doc.paths['/api/assets/intakes/validate'].post['x-zuri-contract']).toBeUndefined()
  })

  it('documents the private Conversation Runtime adapter with process-only bearer auth', () => {
    for (const [version, path] of [
      ['v1', doc.paths['/api/internal/conversation-runtime/v1/{operation}']],
      ['v2', doc.paths['/api/internal/conversation-runtime/v2/{operation}']],
    ]) {
      expect(path.get.parameters[0]).toMatchObject({ name: 'operation', required: true, schema: { type: 'string', enum: ['health'] } })
      expect(path.post.parameters[0].schema.enum).toEqual(['claim', 'renew', 'resolve', 'prepare', 'work-tool', 'credential', 'complete', 'fail', 'send', 'trace', 'status', 'memory'])
      for (const operation of [path.get, path.post]) {
        expect(operation.security).toEqual([{ ConversationRuntimeService: [] }])
        expect(operation['x-zuri-contract']).toBe(`conversation-runtime.${version}`)
        expect(operation.responses[200].content['application/json'].schema).toBeTruthy()
      }
      expect(path.post.requestBody.required).toBe(true)
      expect(path.post.responses[413].description).toContain('64 KiB')
    }
    expect(doc.paths['/api/internal/conversation-runtime/v2/{operation}'].post.description).toContain('PRODUCT_FACTS')
    expect(doc.components.securitySchemes.ConversationRuntimeService).toMatchObject({ type: 'http', scheme: 'bearer' })
  })

  it('documents explicit owner-only LINE stock disclosure as a strict versioned grant', () => {
    const operation = doc.paths['/api/inventory/line-stock-disclosure'].post
    expect(operation.security).toEqual([{ SessionAuth: [] }])
    expect(operation['x-zuri-contract']).toBe('line-stock-disclosure/v1')
    expect(doc.tags).toContainEqual({ name: 'Inventory', description: 'Explicitly scoped inventory disclosure policy administration' })
    expect(operation.description).toContain('active OWNER')
    expect(operation.description).toContain('expectedVersion')
    expect(operation.description).toContain('price')
    const schema = operation.requestBody.content['application/json'].schema
    expect(schema).toMatchObject({ type: 'object', additionalProperties: false })
    expect([...schema.required].sort()).toEqual(['businessId', 'enabled', 'expectedVersion', 'lineOaAccountId', 'productId', 'reason'])
    expect(Object.keys(schema.properties).sort()).toEqual(['businessId', 'enabled', 'expectedVersion', 'lineOaAccountId', 'productId', 'reason'])
    expect(schema.properties.businessId).toMatchObject({ type: 'string', minLength: 1, maxLength: 200 })
    expect(schema.properties.lineOaAccountId).toMatchObject({ type: 'string', minLength: 1, maxLength: 200 })
    expect(schema.properties.productId).toMatchObject({ type: 'string', minLength: 1, maxLength: 200 })
    expect(schema.properties.enabled).toMatchObject({ type: 'boolean' })
    expect(schema.properties.expectedVersion).toMatchObject({ type: 'integer', minimum: 0 })
    expect(schema.properties.reason).toMatchObject({ type: 'string', minLength: 1, maxLength: 2000 })
    for (const status of ['400', '401', '404', '409']) expect(operation.responses).toHaveProperty(status)
    expect(operation.responses['409'].description).toContain('expectedVersion')
  })

  it('retires Edge and harness routes while keeping signed LINE ingress and PRP model credentials', () => {
    const retiredPaths = [
      '/api/agent/heartbeat',
      '/api/agent/line-asset-handoff',
      '/api/agent/line-delivery',
      '/api/agent/line-webhook',
      '/api/assets/evidence/{id}/extraction-job',
      '/api/edge/extraction-jobs/claim',
      '/api/edge/extraction-jobs/{id}/evidence',
      '/api/edge/extraction-jobs/{id}/complete',
      '/api/edge/extraction-jobs/{id}/fail',
      '/api/edge/pairing/start',
      '/api/edge/pairing/approve',
      '/api/edge/pairing/poll',
      '/api/platform/edge-devices/credentials',
      '/api/platform/edge-devices/credentials/{id}',
      '/api/platform/harness-pairing/start',
      '/api/platform/harness-pairing/approve',
      '/api/platform/harness-pairing/poll',
      '/api/platform/harness-devices',
      '/api/platform/harness-devices/{id}',
      '/api/platform/programme-usage-reports/whoami',
    ]
    for (const route of retiredPaths) expect(doc.paths[route], route).toBeUndefined()
    expect(doc.paths['/api/line-oa/accounts/{id}/webhook'].post).toBeTruthy()
    expect(doc.paths['/api/integration/model-providers'].post).toBeTruthy()
  })

  it('keeps every operation structurally valid and declares path parameters', () => {
    for (const [routePath, pathItem] of Object.entries(doc.paths)) {
      const pathParameters = [...routePath.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!HTTP_METHODS.has(method.toUpperCase())) continue
        expect(operation.summary, `${method.toUpperCase()} ${routePath} has no summary`).toBeTruthy()
        expect(operation.description, `${method.toUpperCase()} ${routePath} has no limitation/contract description`).toBeTruthy()
        expect(operation.responses, `${method.toUpperCase()} ${routePath} has no responses`).toBeTruthy()
        for (const [status, response] of Object.entries(operation.responses)) {
          expect(status === 'default' || /^\d{3}$/.test(status)).toBe(true)
          expect(response.description, `${method.toUpperCase()} ${routePath} response ${status} has no description`).toBeTruthy()
        }
        const declaredParameters = (pathItem.parameters || []).concat(operation.parameters || [])
        for (const parameter of pathParameters) {
          expect(
            declaredParameters.some((entry) => entry.name === parameter && entry.in === 'path' && entry.required === true),
            `${method.toUpperCase()} ${routePath} does not declare required path parameter ${parameter}`
          ).toBe(true)
        }
      }
    }
  })

  it('publishes all nine owner mutation operations with exact CSRF, CAS, replay and refusal transport', () => {
    const candidate = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../docs/architecture/project-manager-system/contracts/phase-b/openapi.candidate.json'), 'utf8'))
    const writes = Object.entries(candidate.paths).flatMap(([routePath, item]) => Object.entries(item)
      .filter(([method]) => ['post', 'patch', 'put', 'delete'].includes(method))
      .map(([method, operation]) => ({ path: routePath.replace('{projectId}', '{id}'), method, operation })))
    expect(writes).toHaveLength(9)
    for (const expected of writes) {
      const operation = doc.paths[expected.path][expected.method]
      expect(operation.operationId).toBe(expected.operation.operationId)
      expect(operation.security).toEqual([{ SessionAuth: [] }])
      expect(operation['x-zuri-contract']).toBeUndefined()
      const headers = operation.parameters.filter((entry) => entry.in === 'header')
      for (const name of ['Origin', 'X-CSRF-Token', 'Idempotency-Key']) {
        expect(headers.find((entry) => entry.name === name)?.required, name).toBe(true)
      }
      const append = expected.operation.operationId === 'createProjectFeature' || expected.operation.operationId === 'captureProjectGovernanceSnapshot'
      expect(headers.some((entry) => entry.name === 'If-Match')).toBe(!append)
      expect(operation.responses[200]).toBeTruthy()
      expect(Boolean(operation.responses[201])).toBe(append)
      for (const status of ['400', '401', '403', '404', '409', '422', '503', ...(!append ? ['412', '428'] : [])]) {
        expect(operation.responses[status].content['application/json'].schema.$ref).toBe('#/components/schemas/MutationError')
        expect(operation.responses[status].headers['X-Request-ID'].schema.format).toBe('uuid')
      }
      const successSchema = expected.operation.operationId === 'captureProjectGovernanceSnapshot' ? 'SnapshotCaptureResult' : 'MutationReceipt'
      expect(operation.responses[200].content['application/json'].schema.$ref).toBe('#/components/schemas/' + successSchema)
      expect(operation.responses[200].headers['Cache-Control'].schema.enum).toEqual(['no-store'])
      expect(operation.responses[200].headers.ETag).toBeTruthy()
    }
    expect(doc.paths['/api/projects/{id}/feature-view'].get.responses[200].headers.ETag.description).toContain('Owner-only')
    expect(doc.paths['/api/projects/{id}/features/{featureId}'].get.responses[200].headers.ETag).toBeTruthy()
  })

  it('preserves runtime provenance-pair, receipt-discriminator, patch and path refinements in generated JSON schemas', () => {
    const ajv = new Ajv({ strict: false, allErrors: true })
    addFormats(ajv)
    // OpenAPI 3.0 uses boolean exclusivity; Ajv's draft-07 dialect uses the
    // numeric bound itself. Preserve the exact constraint when adapting it.
    function draft7(value) {
      if (Array.isArray(value)) return value.map(draft7)
      if (!value || typeof value !== 'object') return value
      const result = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, draft7(child)]))
      for (const [exclusive, bound] of [['exclusiveMinimum', 'minimum'], ['exclusiveMaximum', 'maximum']]) {
        if (typeof result[exclusive] !== 'boolean') continue
        if (result[exclusive]) {
          expect(typeof result[bound]).toBe('number')
          result[exclusive] = result[bound]
          delete result[bound]
        } else delete result[exclusive]
      }
      return result
    }
    const components = draft7(doc.components)
    const compile = (name) => ajv.compile({ components, $ref: '#/components/schemas/' + name })
    const create = compile('FeatureCreateInput')
    const base = { code: 'FE-1', title: 'Feature', problem: 'Problem', outcome: 'Outcome', primaryDomainId: 'DOM-CRM' }
    const uuid = '11111111-1111-4111-8111-111111111111'
    for (const pair of [
      {}, { canonicalFeatureKey: null, governanceSnapshotId: null },
      { canonicalFeatureKey: 'FEAT-001', governanceSnapshotId: uuid },
      { canonicalFeatureKey: 'FEAT-001' }, { governanceSnapshotId: uuid },
      { canonicalFeatureKey: null, governanceSnapshotId: uuid },
      { canonicalFeatureKey: 'FEAT-001', governanceSnapshotId: null },
    ]) expect(create({ ...base, ...pair })).toBe(zFeatureCreateInput.safeParse({ ...base, ...pair }).success)
    const patch = compile('FeaturePatchInput')
    for (const value of [{}, { title: 'Changed' }, { code: 'immutable' }, { lifecycle: 'ACTIVE' }]) {
      expect(patch(value)).toBe(zFeaturePatchInput.safeParse(value).success)
    }
    const record = compile('FeatureRecord')
    const recordBase = {
      ...base, id: uuid, version: 1, projectId: uuid,
      primaryDomain: { domainId: 'DOM-CRM', label: 'Customer', mappingState: 'MAPPED' },
      contributions: [], workLinks: [], requirementBindings: [], lifecycle: 'DRAFT',
      uniqueWorkCount: 0, evidence: [], evidenceState: 'UNAVAILABLE',
    }
    delete recordBase.primaryDomainId
    for (const canonicalFeatureKey of [null, '', 'FEAT-001']) for (const governanceSnapshotId of [null, uuid]) {
      const value = { ...recordBase, canonicalFeatureKey, governanceSnapshotId }
      expect(record(value), JSON.stringify({ canonicalFeatureKey, governanceSnapshotId })).toBe(zFeatureRecord.safeParse(value).success)
    }
    const receipt = compile('MutationReceipt')
    const receiptBase = { receiptId: uuid, targetId: uuid, resourceId: uuid, status: 'COMMITTED', etag: '"token"', recordedAt: '2026-09-17T00:00:00.000Z', auditRef: uuid, requestId: uuid }
    for (const operation of doc.components.schemas.MutationReceipt.properties.operation.enum) {
      for (const targetType of ['PROJECT', 'FEATURE']) for (const httpMethod of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        for (const resourceType of ['PROJECT_FEATURE', 'PROJECT_FEATURE_GRAPH', 'GOVERNANCE_SNAPSHOT']) for (const version of [null, 1]) {
          const value = { ...receiptBase, operation, targetType, httpMethod, resourceType, version }
          expect(receipt(value), JSON.stringify({ operation, targetType, httpMethod, resourceType, version })).toBe(zMutationReceipt.safeParse(value).success)
        }
      }
    }
    const entry = compile('SourceManifestEntry')
    for (const name of ['docs/FEATURES.md', 'docs/a[1]*.md', 'é/file.md', 'one', '/absolute', 'C:/drive', 'C:drive', '../escape', 'a/../escape', './dot', 'a/./dot', 'a//empty', 'trailing/', 'back\\slash', 'nul\u0000file', 'newline\nfile']) {
      const value = { path: name, sha256: 'a'.repeat(64) }
      expect(entry(value), name).toBe(zSourceManifestEntry.safeParse(value).success)
    }
    expect(doc.components.schemas.SourceManifest.properties.schemaVersion.enum).toEqual(['1.0.0', '2.0.0'])
    expect(doc.components.schemas.SourceManifest['x-maxBytes']).toBe(1048576)
  })

  it('carries the real execution-mode enum, not a hand-written copy', () => {
    const modes = doc.components.schemas.FullPlanEnvelope.properties.workstreams.items.properties.executionMode
    expect(modes.enum).toEqual(EXECUTION_MODES)
  })

  // @req FR-252 — the live issuer and Swagger share their strict DTO schemas.
  it('documents the authenticated no-store CSRF issuer and typed refusals', () => {
    const operation = doc.paths['/api/auth/csrf'].get
    expect(operation.operationId).toBe('getApiWriteCsrfToken')
    expect(operation.security).toEqual([{ SessionAuth: [] }])
    expect(operation['x-zuri-contract']).toBeUndefined()
    expect(Object.keys(operation.responses).sort()).toEqual(['200', '401', '403', '503'])
    for (const [status, response] of Object.entries(operation.responses)) {
      expect(response.headers['Cache-Control'].schema.enum).toEqual(['no-store'])
      expect(response.headers).not.toHaveProperty('Access-Control-Allow-Origin')
      if (status !== '200') {
        expect(response.headers['X-Request-ID'].schema.format).toBe('uuid')
        expect(response.content['application/json'].schema.$ref).toBe('#/components/schemas/ApiWriteCsrfError')
      }
    }
    expect(doc.components.schemas.CsrfToken).toMatchObject({
      type: 'object', additionalProperties: false,
      required: ['token', 'expiresAt'],
      properties: { expiresAt: { type: 'string', format: 'date-time' } },
    })
    expect(doc.components.schemas.ApiWriteCsrfError.required).toEqual(['code', 'message', 'requestId', 'retryable'])
    expect(doc.components.schemas.ApiWriteCsrfError.additionalProperties).toBe(false)
  })

  it('publishes bounded Feature reads with runtime schemas and session-only authority', () => {
    const routes = [
      ['/api/projects/{id}/feature-view', 'FeatureView'],
      ['/api/projects/{id}/features', 'FeatureRecordPage'],
      ['/api/projects/{id}/features/{featureId}', 'FeatureRecord'],
      ['/api/projects/{id}/governance-snapshots', 'GovernanceSnapshotPage'],
    ]
    for (const [route, schema] of routes) {
      const operation = doc.paths[route].get
      expect(operation.security).toEqual([{ SessionAuth: [] }])
      expect(operation.responses[200].content['application/json'].schema.$ref).toBe('#/components/schemas/' + schema)
      expect(operation.responses[200].headers['Cache-Control'].schema.enum).toEqual(['no-store'])
      for (const status of [401, 404, 503]) {
        expect(operation.responses[status].content['application/json'].schema.$ref).toBe('#/components/schemas/FeatureReadError')
        expect(operation.responses[status].headers['X-Request-ID'].schema.format).toBe('uuid')
      }
      if (route === '/api/projects/{id}/features') {
        expect(doc.paths[route].post.operationId).toBe('createProjectFeature')
      } else if (route === '/api/projects/{id}/governance-snapshots') {
        expect(doc.paths[route].post.operationId).toBe('captureProjectGovernanceSnapshot')
      } else expect(doc.paths[route].post).toBeUndefined()
    }
    expect(doc.components.schemas.FeatureView.additionalProperties).toBe(false)
    expect(doc.components.schemas.FeatureView.properties.features.maxItems).toBe(200)
    expect(doc.components.schemas.FeatureRecordPage.properties.items.maxItems).toBe(50)
    expect(doc.components.schemas.GovernanceSnapshotMetadata.properties).not.toHaveProperty('sourceManifest')
    expect(doc.components.schemas.GovernanceSnapshotMetadata.properties).not.toHaveProperty('verificationProof')
    expect(doc.paths['/api/projects/{id}/governance-snapshots'].get.responses).toHaveProperty('403')
    expect(doc.paths['/api/projects/{id}/governance-snapshots'].get.responses).toHaveProperty('400')
    expect(doc.paths['/api/projects/{id}/feature-view'].get.responses).toHaveProperty('413')
  })

  it('documents externalRefs on every entity a customer can key', () => {
    const envelope = doc.components.schemas.FullPlanEnvelope.properties
    const workstream = envelope.workstreams.items.properties
    expect(envelope.project.properties.externalRefs).toBeTruthy()
    expect(workstream.externalRefs).toBeTruthy()
    expect(workstream.items.items.properties.externalRefs).toBeTruthy()
    expect(workstream.milestones.items.properties.externalRefs).toBeTruthy()
    expect(workstream.gates.items.properties.externalRefs).toBeTruthy()
    expect(workstream.containers.items.properties.externalRefs).toBeTruthy()
  })

  it('keeps strict() visible to integrators as additionalProperties:false', () => {
    expect(doc.components.schemas.FullPlanEnvelope.additionalProperties).toBe(false)
    expect(doc.components.schemas.AssetIntakeEnvelope.additionalProperties).toBe(false)
    expect(doc.components.schemas.ExternalRef.required).toEqual(expect.arrayContaining(['system', 'id']))
  })

  it('accepts legacy envelope versions and the stable identity version', () => {
    expect(doc.components.schemas.FullPlanEnvelope.properties.schemaVersion.enum).toEqual(['1.0', '1.1', '1.2'])
  })

  it('is deterministic — same input, byte-identical document', () => {
    expect(JSON.stringify(buildOpenApiDocument({ serverUrl: 'http://localhost:3100' }))).toBe(JSON.stringify(doc))
  })
})

// The published JSON Schema contract is hand-maintained for consumers that
// cannot read OpenAPI. This guard fails the build the moment it drifts from the
// Zod schema that actually runs.
describe('contracts/plan-envelope.schema.json mirrors the Zod schema', () => {
  const contract = JSON.parse(
    readFileSync(path.resolve(__dirname, '../../contracts/plan-envelope.schema.json'), 'utf8')
  )
  const generated = doc.components.schemas.FullPlanEnvelope
  const defs = contract.$defs

  const fullContract = contract.$defs.fullPlan
  const propertyNames = (schema) => Object.keys(schema.properties || {}).sort()

  it('exposes the same top-level fields', () => {
    expect(propertyNames(fullContract)).toEqual(propertyNames(generated))
    expect(fullContract.properties.schemaVersion.enum).toEqual(generated.properties.schemaVersion.enum)
  })

  it('exposes the same entity fields', () => {
    const gws = generated.properties.workstreams.items
    expect(propertyNames(fullContract.properties.workstreams.items)).toEqual(propertyNames(gws))
    expect(propertyNames(fullContract.properties.project)).toEqual(propertyNames(generated.properties.project))
    expect(propertyNames(defs.item)).toEqual(propertyNames(gws.properties.items.items))
    expect(propertyNames(defs.container)).toEqual(propertyNames(gws.properties.containers.items))
    expect(propertyNames(defs.milestone)).toEqual(propertyNames(gws.properties.milestones.items))
    expect(propertyNames(defs.gate)).toEqual(propertyNames(gws.properties.gates.items))
    expect(propertyNames(defs.externalRef)).toEqual(propertyNames(doc.components.schemas.ExternalRef))
  })

  it('keeps the execution enums identical', () => {
    const gws = generated.properties.workstreams.items
    expect(fullContract.properties.workstreams.items.properties.executionMode.enum).toEqual(
      gws.properties.executionMode.enum
    )
    expect(fullContract.properties.workstreams.items.properties.progressStrategy.enum).toEqual(
      gws.properties.progressStrategy.enum
    )
  })
})
