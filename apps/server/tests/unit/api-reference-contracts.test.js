import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { buildOpenApiDocument } from '@/modules/project-manager/api-docs/openapi'
import { CUSTOMER_SURFACE_OPERATIONS } from '@/modules/project-manager/api-docs/customer-surface'
import { documentCoverage } from '@/modules/project-manager/api-docs/reference-html'
import {
  EXECUTION_MODES, PROJECT_STATUSES, PROJECT_PRIORITIES, WORK_STATUSES, LINE_OA_ACCOUNT_ACTIONS,
} from '@/lib/validation/enums'
import { zWorkItemInput } from '@/lib/validation/entities'
import { zSignupBody, zProfileBody } from '@/modules/identity/auth-contract'
import { PASSWORD_MIN_LENGTH } from '@/modules/identity/auth-service'

// @req FR-019 — the customer-facing API documentation is derived from the
// handlers' own schemas and enums; these guards fail the build when a documented
// operation has no route behind it, cites a requirement its route does not
// carry, or restates an enum instead of deriving it.
// @spec SDD-008 — Zod at the boundary is a contract only tests enforce.
// @tested tests/unit/api-reference-contracts.test.js

const API_ROOT = path.resolve(__dirname, '../../src/app/api')
const doc = buildOpenApiDocument({ serverUrl: 'http://localhost:3100' })
const METHODS = ['get', 'post', 'put', 'patch', 'delete']

function listRouteFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name)
    return entry.isDirectory() ? listRouteFiles(absolute) : (entry.name === 'route.js' ? [absolute] : [])
  })
}

// Route files on disk, keyed by their OpenAPI path.
const routes = new Map(listRouteFiles(API_ROOT).map((file) => {
  const relative = path.relative(API_ROOT, path.dirname(file)).split(path.sep).join('/')
  const key = (`/api/${relative}`).replace(/\/$/, '').replace(/\[([^\]]+)\]/g, '{$1}')
  const source = readFileSync(file, 'utf8')
  const methods = new Set([...source.matchAll(/export\s+(?:(?:async\s+)?function\s+|const\s+)(GET|POST|PUT|PATCH|DELETE)\b/g)].map((match) => match[1].toLowerCase()))
  const requirements = new Set([...source.matchAll(/@req\s+([^\n]+)/g)].flatMap((match) => match[1].match(/\b(?:FR|NFR|BR|SEC|SDD)-\d+\b/g) || []))
  return [key, { methods, requirements, source }]
}))

describe('documented operations exist as route handlers', () => {
  it('every operation in the document has a handler of that method', () => {
    const missing = []
    for (const [docPath, item] of Object.entries(doc.paths)) {
      if (docPath === '/oauth/notion/callback') continue // exact unprefixed OAuth callback
      for (const method of METHODS) {
        if (!item[method]) continue
        const route = routes.get(docPath)
        if (!route) { missing.push(`${method.toUpperCase()} ${docPath} (no route.js)`); continue }
        if (!route.methods.has(method)) missing.push(`${method.toUpperCase()} ${docPath} (no handler)`)
      }
    }
    expect(missing).toEqual([])
  })

  it('every route handler is documented', () => {
    const undocumented = []
    for (const [routePath, route] of routes) {
      for (const method of route.methods) {
        if (!doc.paths[routePath]?.[method]) undocumented.push(`${method.toUpperCase()} ${routePath}`)
      }
    }
    expect(undocumented).toEqual([])
  })

  it('customer-surface entries each name a real route, method and requirement annotation', () => {
    for (const entry of CUSTOMER_SURFACE_OPERATIONS) {
      const label = `${entry.method.toUpperCase()} ${entry.path}`
      const route = routes.get(entry.path)
      expect(route, `${label}: no route.js`).toBeTruthy()
      expect(route.methods.has(entry.method), `${label}: handler missing`).toBe(true)
      expect(doc.paths[entry.path][entry.method], `${label}: not in the document`).toBeTruthy()
      expect(entry.req.length, `${label}: cites no requirement`).toBeGreaterThan(0)
      for (const id of entry.req) {
        expect(route.requirements.has(id), `${label}: route file carries no @req ${id}`).toBe(true)
      }
    }
  })

  it('operations are unique in the catalog', () => {
    const keys = CUSTOMER_SURFACE_OPERATIONS.map((entry) => `${entry.method} ${entry.path}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('customer-facing coverage', () => {
  it('documents the surface a developer tries first with a real contract, not an inventory stub', () => {
    const mustDocument = [
      'post /api/auth/signup', 'post /api/auth/login', 'get /api/viewer', 'get /api/health',
      'post /api/onboarding/profile', 'post /api/onboarding/workspaces',
      'get /api/projects', 'post /api/projects', 'patch /api/projects/{id}',
      'post /api/work', 'patch /api/work/{id}', 'post /api/workstreams',
      'post /api/inventory/products', 'patch /api/inventory/products/{id}',
      'post /api/crm/customers/{customerId}/consent',
      'get /api/line-oa/accounts', 'post /api/line-oa/accounts', 'patch /api/line-oa/accounts/{id}',
    ]
    for (const key of mustDocument) {
      const [method, route] = key.split(' ')
      const operation = doc.paths[route]?.[method]
      expect(operation, key).toBeTruthy()
      expect(operation['x-zuri-contract'], key).not.toBe('route-inventory')
      if (route !== '/api/health') expect(operation.responses['500'], `${key} has no generic 500`).toBeTruthy()
      expect(operation['x-summary-th'], `${key} has no Thai summary`).toBeTruthy()
    }
  })

  it('does not let coverage shrink', () => {
    const coverage = documentCoverage(doc)
    // Before this change 63 of 493 operations (53 of 377 paths) carried a named
    // contract rather than the generic route-inventory stub; the catalog adds its own.
    expect(coverage.documentedOperations).toBeGreaterThanOrEqual(63 + CUSTOMER_SURFACE_OPERATIONS.length)
    expect(coverage.operations).toBeGreaterThanOrEqual(494)
  })

  it('describes the generic 500 body and carries the requestId header', () => {
    const response = doc.paths['/api/projects'].post.responses['500']
    const schema = response.content['application/json'].schema
    expect(schema.required).toEqual(expect.arrayContaining(['error', 'code', 'requestId']))
    expect(schema.properties.code.enum).toEqual(['INTERNAL_ERROR'])
    expect(schema.properties.requestId.format).toBe('uuid')
    expect(response.headers['X-Request-ID'].schema.format).toBe('uuid')
  })

  it('marks session writes with the Origin/CSRF refusal shape and public routes as unauthenticated', () => {
    expect(doc.paths['/api/auth/signup'].post.security).toEqual([])
    expect(doc.paths['/api/health'].get.security).toEqual([])
    expect(doc.paths['/api/projects'].post.security).toEqual([{ SessionAuth: [] }])
    expect(doc.paths['/api/projects'].post.responses['403'].content['application/json'].schema.anyOf).toHaveLength(2)
    expect(doc.paths['/api/auth/logout-all'].post.parameters).toContainEqual(expect.objectContaining({ name: 'X-CSRF-Token', required: true }))
  })
})

describe('enums and limits derive from their source of truth', () => {
  const body = (route, method) => doc.paths[route][method].requestBody.content['application/json'].schema

  it('project status and priority come from enums.js', () => {
    const project = body('/api/projects', 'post')
    expect(project.properties.status.enum).toEqual(PROJECT_STATUSES)
    expect(project.properties.priority.enum).toEqual(PROJECT_PRIORITIES)
  })

  it('work item status comes from enums.js; execution mode from enums.js', () => {
    expect(body('/api/work', 'post').properties.status.enum).toEqual(WORK_STATUSES)
    expect(body('/api/workstreams', 'post').properties.executionMode.enum).toEqual(EXECUTION_MODES)
    const query = doc.paths['/api/work'].get.parameters.find((parameter) => parameter.name === 'status')
    expect(query.schema.enum).toEqual(WORK_STATUSES)
  })

  it('LINE OA account actions come from enums.js', () => {
    expect(body('/api/line-oa/accounts/{id}', 'patch').properties.action.enum).toEqual(LINE_OA_ACCOUNT_ACTIONS)
  })

  it('request bodies are the handlers’ own Zod schemas', () => {
    expect(body('/api/projects', 'post').required).toEqual(expect.arrayContaining(['workspaceId', 'name']))
    expect(body('/api/work', 'post').required).toEqual(expect.arrayContaining(['workstreamId', 'subtype', 'title']))
    expect(Object.keys(body('/api/work', 'post').properties).sort()).toEqual(Object.keys(zWorkItemInput.shape).sort())
    expect(Object.keys(body('/api/onboarding/profile', 'post').properties).sort()).toEqual(Object.keys(zProfileBody.shape).sort())
    expect(body('/api/onboarding/profile', 'post').additionalProperties).toBe(false)
  })

  it('the password minimum is the one hashPassword enforces', () => {
    expect(body('/api/auth/signup', 'post').properties.password.minLength).toBe(PASSWORD_MIN_LENGTH)
    expect(zSignupBody.safeParse({ email: 'a@b.co', displayName: 'A', password: 'x'.repeat(PASSWORD_MIN_LENGTH - 1) }).success).toBe(false)
    expect(zSignupBody.safeParse({ email: 'a@b.co', displayName: 'A', password: 'x'.repeat(PASSWORD_MIN_LENGTH) }).success).toBe(true)
  })

  it('catalog request examples satisfy their own schemas', () => {
    for (const entry of CUSTOMER_SURFACE_OPERATIONS) {
      if (!entry.body || entry.bodyExample === undefined) continue
      const parsed = entry.body.safeParse(entry.bodyExample)
      expect(parsed.success, `${entry.method.toUpperCase()} ${entry.path}: ${parsed.error?.issues.map((issue) => issue.message).join('; ')}`).toBe(true)
    }
  })
})
