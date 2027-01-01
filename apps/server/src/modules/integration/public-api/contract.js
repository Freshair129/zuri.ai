// @req FR-318 — the shapes of the versioned public surface, used by the handlers
// and by its OpenAPI document so the two cannot drift. A published version
// changes only additively.
// @spec ADR-133, SDD-008
// @tested tests/integration/fr318-public-api.test.js

import { z } from 'zod'
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi'

extendZodWithOpenApi(z)

export const PAGE_LIMIT_DEFAULT = 50
export const PAGE_LIMIT_MAX = 200

// The codes a consumer may branch on. API_RATE_LIMITED is answered by the shared
// middleware, which already uses this envelope.
export const PUBLIC_API_ERRORS = Object.freeze({
  VALIDATION_FAILED: { status: 400, message: 'The request is not valid.' },
  INVALID_CURSOR: { status: 400, message: 'The cursor is not valid.' },
  UNAUTHENTICATED: { status: 401, message: 'A valid service credential is required.' },
  SCOPE_DENIED: { status: 403, message: 'The credential does not hold the scope this operation needs.' },
  NOT_FOUND: { status: 404, message: 'Not found.' },
  API_RATE_LIMITED: { status: 429, message: 'Too many requests.' },
  INTERNAL_ERROR: { status: 500, message: 'The request could not be completed.' },
})

export const zPageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT),
  cursor: z.string().optional(),
}).strict()

export const zError = z.object({
  code: z.enum(Object.keys(PUBLIC_API_ERRORS)),
  message: z.string(),
  requestId: z.string(),
  retryable: z.boolean(),
  retryAfterSeconds: z.number().int().optional(),
}).openapi('Error')

export const zBusiness = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
}).openapi('Business')

export const zBusinessPage = z.object({
  data: z.array(zBusiness),
  nextCursor: z.string().nullable(),
}).openapi('BusinessPage')

// One entry per published operation.
export const LIST_BUSINESSES = Object.freeze({
  method: 'get',
  path: '/api/v1/businesses',
  operationId: 'listBusinesses',
  summary: 'List the active Businesses this credential is bound to',
  scope: 'businesses:read',
  query: zPageQuery,
  response: zBusinessPage,
})

export const PUBLIC_API_OPERATIONS = Object.freeze([LIST_BUSINESSES])
