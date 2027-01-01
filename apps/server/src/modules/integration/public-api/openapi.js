// @req FR-318 — the public surface's own OpenAPI document, built from the same
// contract its handlers use. It is separate from the internal one (FR-019).
// @spec ADR-133
// @tested tests/integration/fr318-public-api.test.js

import { OpenAPIRegistry, OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi'
import { PUBLIC_API_ERRORS, PUBLIC_API_OPERATIONS, zError } from './contract.js'

const json = (schema, description) => ({ description, content: { 'application/json': { schema } } })

function errorResponses() {
  const codesByStatus = {}
  for (const [code, { status }] of Object.entries(PUBLIC_API_ERRORS)) {
    (codesByStatus[status] ||= []).push(code)
  }
  return Object.fromEntries(
    Object.entries(codesByStatus).map(([status, codes]) => [status, json(zError, codes.join(', '))]),
  )
}

export function buildPublicOpenApiDocument() {
  const registry = new OpenAPIRegistry()
  const security = registry.registerComponent('securitySchemes', 'ServiceCredential', {
    type: 'http',
    scheme: 'bearer',
    description: 'A Tenant service credential, with an explicit list of scopes and an expiry.',
  })
  for (const operation of PUBLIC_API_OPERATIONS) {
    registry.registerPath({
      method: operation.method,
      path: operation.path,
      operationId: operation.operationId,
      summary: operation.summary,
      security: [{ [security.name]: [] }],
      'x-zuri-scope': operation.scope,
      request: { query: operation.query },
      responses: { 200: json(operation.response, 'OK'), ...errorResponses() },
    })
  }
  return new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'Zuri public API',
      version: '1.0.0',
      description: 'For outside services. Fields and operations are only ever added within version 1. '
        + 'Lists are ordered and paged with `limit` and the opaque `nextCursor`.',
    },
  })
}
