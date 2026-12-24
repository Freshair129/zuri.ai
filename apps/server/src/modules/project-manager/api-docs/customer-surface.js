import { z } from 'zod'
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi'
import {
  zProjectInput, zProjectUpdate, zWorkstreamInput, zWorkstreamUpdate, zWorkItemInput, zWorkItemUpdate,
} from '@/lib/validation/entities'
import {
  EXECUTION_MODES, PROJECT_STATUSES, PROJECT_PRIORITIES, WORK_STATUSES, LINE_OA_ACCOUNT_STATUSES,
} from '@/lib/validation/enums'
import { zProjectListQuery, zProjectListResponse } from '../application/project-list-read-model'
import { zSignupBody, zLoginBody, zProfileBody, zOnboardingWorkspaceBody } from '@/modules/identity/auth-contract'
import { zApiWriteCsrfError } from '@/modules/identity/api-write-csrf'
import { zCreateProduct, zProductAction } from '@/modules/inventory/domain/inventory'
import { zConnectLineOaAccount, zLineOaAccountAction } from '@/modules/line-oa-studio/domain/line-oa-account'
import { zRecordCustomerConsent } from '@/modules/crm/customer-consent-service'

// @req FR-019 — the customer-facing slice of the machine-readable API contract.
// Request bodies and query strings are the Zod schemas the handlers and services
// actually parse (entities.js, inventory.js, line-oa-account.js, auth-contract.js,
// ...), enums come from src/lib/validation/enums.js, and the FR ids on every
// entry are asserted against the `@req` annotations of the route file that
// implements it. Nothing here is a second copy of a validation rule.
// @spec ADR-003, SEC-006, SDD-008
// @tested tests/unit/api-reference-contracts.test.js, tests/integration/openapi-docs.test.js

// Imports are hoisted above openapi.js's own call, so extend here too (idempotent).
extendZodWithOpenApi(z)

// ---------------------------------------------------------------- response shapes

// The persisted rows these routes return carry more columns than are listed;
// the listed ones are the stable, documented fields (`additionalProperties`).
const open = (schema, description) => schema.openapi({ additionalProperties: true, description })

const zUser = z.object({ id: z.string(), code: z.string(), displayName: z.string() })

const zProject = open(z.object({
  id: z.string(), code: z.string(), name: z.string(),
  businessId: z.string().nullable(), workspaceId: z.string(),
  description: z.string().nullable(), type: z.string(),
  status: z.enum(PROJECT_STATUSES), priority: z.enum(PROJECT_PRIORITIES).nullable(),
  picPersonId: z.string().nullable(),
  startAt: z.string().datetime().nullable(), targetAt: z.string().datetime().nullable(),
  version: z.number().int(),
}), 'A Project row. Listed fields are stable; further columns may be added.')

const zWorkstream = open(z.object({
  id: z.string(), code: z.string(), name: z.string(), projectId: z.string(),
  executionMode: z.enum(EXECUTION_MODES), status: z.string(), version: z.number().int(),
}), 'A Workstream row. Listed fields are stable; further columns may be added.')

const zWorkItem = open(z.object({
  id: z.string(), code: z.string(), title: z.string(), workstreamId: z.string(),
  containerId: z.string().nullable(), subtype: z.string(), status: z.enum(WORK_STATUSES),
  assigneeRef: z.string().nullable(), weight: z.number(), version: z.number().int(),
}), 'A WorkItem row. Listed fields are stable; further columns may be added.')

const zLineOaAccount = open(z.object({
  id: z.string(), code: z.string(), displayName: z.string(),
  status: z.enum(LINE_OA_ACCOUNT_STATUSES), version: z.number().int(),
}), 'A LINE OA Studio account with computed health. Listed fields are stable.')

const zProduct = open(z.object({
  id: z.string(), code: z.string(), businessId: z.string(), productMasterId: z.string(),
  name: z.string().nullable(), unit: z.string(), stockPolicy: z.string(), version: z.number().int(),
}), 'A Product / SKU row. Listed fields are stable.')

const zHealth = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.enum(['ok', 'unreachable']),
  uptimeSeconds: z.number().int().nonnegative(),
  dbLatencyMs: z.number().nonnegative(),
  checkedAt: z.string().datetime(),
}).openapi({ description: 'States and counts only; no host, provider name or error text can leave through this route (SEC-009).' })

const zSuccessFlag = z.object({ success: z.literal(true) })
const zAuthFailure = z.object({
  success: z.literal(false),
  error: z.string(),
  retryAfterSeconds: z.number().int().positive().optional(),
})
const zResult = z.record(z.string(), z.unknown())

// The generic server-failure body introduced with the demo hardening (PR #877):
// the real error text is logged server-side, the caller gets an id to quote.
export const zInternalError = z.object({
  error: z.string().openapi({ example: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง (Internal server error)' }),
  code: z.literal('INTERNAL_ERROR'),
  requestId: z.string().uuid().describe('Also sent as the X-Request-ID response header. Quote it when reporting a problem.'),
}).strict()

// --------------------------------------------------------------- error vocabulary

const E = {
  400: 'Validation failed — body or query does not match the schema. `issues` lists `path: message` pairs.',
  401: 'No valid session (AUTH_REQUIRED). Sign in with POST /api/auth/login and send the session cookie.',
  403: 'Authenticated but not allowed for this scope, or CSRF_INVALID: a write must carry an Origin header equal to the configured application origin.',
  404: 'Not found — or outside your visible scope. Scope refusals are deliberately indistinguishable from absence.',
  409: 'Conflict — duplicate code, stale `version` (optimistic concurrency) or a state that forbids the action.',
  422: 'Well-formed but refused by a business rule (the `error` text names it).',
  429: 'Rate limited. Honour the Retry-After header.',
  500: 'Unclassified server failure. Generic body with a requestId; details are logged server-side only.',
  503: 'A dependency (session store, database) is unavailable. Nothing was changed; retry later.',
}

// ----------------------------------------------------------------------- catalog

const SESSION = 'session'
const PUBLIC = 'public'

/** One entry per documented operation. `req` ids are verified against the route file. */
export const CUSTOMER_SURFACE_OPERATIONS = [
  // ---- Health
  {
    method: 'get', path: '/api/health', tag: 'Health', auth: PUBLIC, req: ['FR-142'],
    summary: 'Liveness probe', th: 'ตรวจสถานะระบบ (liveness)',
    description: 'Runs one trivial query against the application database. 200 when it answers, 503 `degraded` when it does not. Unauthenticated, read-only, never cached.',
    success: { status: 200, schema: zHealth, description: 'Service and database are up.', example: { status: 'ok', db: 'ok', uptimeSeconds: 8123, dbLatencyMs: 2, checkedAt: '2026-12-03T09:00:00.000Z' } },
    errors: [503], errorSchemas: { 503: zHealth }, errorText: { 503: 'Database unreachable — `status: degraded`.' },
  },
  // ---- Auth
  {
    method: 'post', path: '/api/auth/signup', tag: 'Auth', auth: PUBLIC, req: ['FR-120'],
    summary: 'Create an account and start a session', th: 'สมัครสมาชิกและเริ่มเซสชัน',
    description: 'Public. Creates a Person and credential and nothing else: no Tenant, Business, Workspace or membership. The response signs the new person in (HttpOnly session cookie) and points at the onboarding PROFILE step. Accepts JSON or a form post. Rate limited per source. A deployment may close public signup, in which case `inviteToken` must carry a live invite code.',
    body: zSignupBody, bodyExample: { email: 'owner@example.com', displayName: 'Somchai Owner', password: 'correct-horse-9' },
    success: { status: 201, schema: z.object({ success: z.literal(true), user: zUser, session: z.boolean(), redirect: z.string() }), description: 'Account created. `session: false` means the account exists but sign-in must be done via /api/auth/login.', example: { success: true, user: { id: 'cm0a1b2c3', code: 'PER-0001', displayName: 'Somchai Owner' }, session: true, redirect: '/onboarding/profile' } },
    errors: [400, 403, 409, 429, 500, 503], errorSchemas: { 400: zAuthFailure, 403: zAuthFailure, 409: zAuthFailure, 429: zAuthFailure, 503: zAuthFailure },
    errorText: { 400: 'EMAIL_INVALID, DISPLAY_NAME_REQUIRED or PASSWORD_INVALID (minimum 8 characters).', 403: 'SIGNUP_CLOSED.', 409: 'EMAIL_TAKEN (or PERSON_CODE_EXHAUSTED).', 429: 'RATE_LIMITED.', 503: 'SIGNUP_UNAVAILABLE.' },
    cookie: true,
  },
  {
    method: 'post', path: '/api/auth/login', tag: 'Auth', auth: PUBLIC, req: ['FR-046', 'FR-296'],
    summary: 'Sign in', th: 'เข้าสู่ระบบ',
    description: 'Verifies the email and password, limits attempts per account and per source, and sets the signed HttpOnly session cookie. Accepts JSON or a form post.',
    body: zLoginBody, bodyExample: { username: 'owner@example.com', password: 'correct-horse-9', remember: false },
    success: { status: 200, schema: z.object({ success: z.literal(true), user: z.record(z.string(), z.unknown()), redirect: z.string() }), description: 'Signed in; session cookie set.', example: { success: true, user: { id: 'cm0a1b2c3', displayName: 'Somchai Owner' }, redirect: '/businesses' } },
    errors: [401, 429, 500, 503], errorSchemas: { 401: zAuthFailure, 429: zAuthFailure, 503: zAuthFailure },
    errorText: { 401: 'INVALID_CREDENTIALS — the same answer for an unknown email and a wrong password.', 429: 'LOGIN_RATE_LIMITED with retryAfterSeconds.', 503: 'AUTH_UNAVAILABLE.' },
    cookie: true,
  },
  {
    method: 'post', path: '/api/auth/logout', tag: 'Auth', auth: SESSION, req: ['FR-095'],
    summary: 'Sign out this session', th: 'ออกจากระบบ (เซสชันนี้)',
    description: 'Revokes the current session token and clears the cookie. Succeeds without a session.',
    success: { status: 200, schema: zSuccessFlag, description: 'Session revoked and cookie cleared.', example: { success: true } },
    errors: [403, 500, 503], errorSchemas: { 403: zApiWriteCsrfError, 503: zAuthFailure }, errorText: { 503: 'AUTH_UNAVAILABLE — revocation failed; the cookie is still cleared.' },
  },
  {
    method: 'post', path: '/api/auth/logout-all', tag: 'Auth', auth: SESSION, csrf: true, req: ['FR-095'],
    summary: 'Sign out every session of this person', th: 'ออกจากระบบทุกอุปกรณ์',
    description: 'Revokes all sessions of the authenticated person and clears the cookie. Requires the session-bound X-CSRF-Token from GET /api/auth/csrf.',
    success: { status: 200, schema: z.object({ revoked: z.number().int().nonnegative() }), description: 'Number of sessions revoked; the cookie is cleared.', example: { revoked: 2 } },
    errors: [401, 403, 503], errorText: { 401: 'AUTHENTICATION_REQUIRED — no live session.', 503: 'SESSION_UNAVAILABLE — nothing was revoked.' },
  },
  {
    method: 'get', path: '/api/viewer', tag: 'Auth', auth: SESSION, req: ['FR-031'],
    summary: 'Who am I', th: 'ข้อมูลผู้ใช้ปัจจุบัน',
    description: 'The trusted principal and the scopes (Business, Tenant, Portfolio) the session may see. Everything else in the API authorizes against this server-resolved viewer — never against ids in a request.',
    success: { status: 200, schema: zResult, description: 'The resolved viewer: principal, visible and owned Business ids.' },
    errors: [401, 500, 503],
  },
  {
    method: 'get', path: '/api/profile', tag: 'Auth', auth: SESSION, req: ['FR-038'],
    summary: 'Read my profile and permissions', th: 'อ่านโปรไฟล์และสิทธิ์ของฉัน',
    description: 'The signed-in person’s own profile and the permission summary the console renders.',
    success: { status: 200, schema: zResult, description: 'Own profile and permission view.' },
    errors: [401, 500, 503],
  },
  // ---- Onboarding / workspaces
  {
    method: 'get', path: '/api/onboarding/state', tag: 'Onboarding', auth: SESSION, req: ['FR-066'],
    summary: 'Read my onboarding state', th: 'สถานะ onboarding ของฉัน',
    description: 'Profile completion, the person’s own pending invitations and joined Workspaces, and the routing answer (profile setup, waiting room, workspace home or Business routing). Exposes no scope inventory.',
    success: { status: 200, schema: zResult, description: 'Onboarding state and next route.' },
    errors: [401, 500, 503],
  },
  {
    method: 'post', path: '/api/onboarding/profile', tag: 'Onboarding', auth: SESSION, csrf: false, req: ['FR-066', 'FR-122'],
    summary: 'Complete my profile', th: 'กรอกโปรไฟล์ของฉัน',
    description: 'Completes the profile of the session’s own person; the target is always the trusted session principal. Unknown fields are refused (strict schema). `displayName` is composed from the two names when omitted.',
    body: zProfileBody, bodyExample: { firstName: 'Somchai', lastName: 'Owner', phone: '0812345678' },
    success: { status: 200, schema: zResult, description: 'The updated profile / onboarding state.' },
    errors: [400, 401, 403, 500, 503],
  },
  {
    method: 'post', path: '/api/onboarding/workspaces', tag: 'Onboarding', auth: SESSION, req: ['FR-066'],
    summary: 'Create my first Workspace', th: 'สร้าง Workspace แรกของฉัน',
    description: 'The owner path: creates a top-level Workspace with the caller as its OWNER. Requires a completed profile first and creates no Tenant, Business, Space or Project rows.',
    body: zOnboardingWorkspaceBody, bodyExample: { name: 'Acme Co.' },
    success: { status: 200, schema: zResult, description: 'The created Workspace and membership.' },
    errors: [400, 401, 403, 409, 500, 503],
  },
  {
    method: 'patch', path: '/api/workspaces/{id}', tag: 'Workspaces', auth: SESSION, req: ['FR-001'],
    summary: 'Rename or change the status of a Workspace', th: 'แก้ไขชื่อ/สถานะ Workspace',
    description: 'Requires write authority over the Workspace’s Business. Only `name` and `status` are applied.',
    body: z.object({ name: z.string().min(1).optional(), status: z.string().optional() }), bodyExample: { name: 'Acme — Operations' },
    success: { status: 200, schema: zResult, description: 'The updated Workspace.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'delete', path: '/api/workspaces/{id}', tag: 'Workspaces', auth: SESSION, req: ['FR-001'],
    summary: 'Archive a Workspace', th: 'เก็บถาวร (archive) Workspace',
    description: 'Archives — never hard-deletes — the Workspace. Requires write authority over its Business.',
    success: { status: 200, schema: zResult, description: 'The archived Workspace.' },
    errors: [401, 403, 404, 409, 500, 503],
  },
  // ---- Projects
  {
    method: 'get', path: '/api/projects', tag: 'Projects', auth: SESSION, req: ['FR-003'],
    summary: 'List Projects', th: 'รายการโปรเจกต์',
    description: 'Scoped list. A non-operator caller must pass `businessId` or `workspaceId` (or `tenantId` with a visible Business). `view` selects the list, overview, timeline or workspace projection.',
    query: zProjectListQuery,
    success: { status: 200, schema: zProjectListResponse, description: 'Bounded page of Projects in scope (`limit`, `truncated`). The overview, timeline and workspace views return their own projections.' },
    errors: [400, 401, 403, 404, 500, 503],
  },
  {
    method: 'post', path: '/api/projects', tag: 'Projects', auth: SESSION, req: ['FR-003', 'FR-072'],
    summary: 'Create a Project', th: 'สร้างโปรเจกต์',
    description: 'Requires write authority over the governing Business. `code` is generated when omitted. `businessId`, when sent, must match the Workspace’s Business.',
    body: zProjectInput, bodyExample: { workspaceId: 'cm0workspace1', name: 'Q1 Launch', status: 'PLANNED', priority: 'HIGH' },
    success: { status: 200, schema: zProject, description: 'The created Project.', example: { id: 'cm0project1', code: 'PRJ-Q1-LAUNCH', name: 'Q1 Launch', businessId: 'cm0business1', workspaceId: 'cm0workspace1', description: null, type: 'GENERAL', status: 'PLANNED', priority: 'HIGH', picPersonId: null, startAt: null, targetAt: null, version: 1 } },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'get', path: '/api/projects/{id}', tag: 'Projects', auth: SESSION, req: ['FR-003'],
    summary: 'Read one Project', th: 'อ่านโปรเจกต์รายตัว',
    description: 'Returns the Project when it is inside the caller’s visible scope.',
    success: { status: 200, schema: zProject, description: 'The Project.' },
    errors: [401, 404, 500, 503],
  },
  {
    method: 'patch', path: '/api/projects/{id}', tag: 'Projects', auth: SESSION, req: ['FR-003'],
    summary: 'Update a Project', th: 'แก้ไขโปรเจกต์',
    description: 'Partial update. Moving a Project to another Workspace requires write authority over both. Send the last-read `version` to detect concurrent edits.',
    body: zProjectUpdate, bodyExample: { status: 'ACTIVE', version: 1 },
    success: { status: 200, schema: zProject, description: 'The updated Project.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'delete', path: '/api/projects/{id}', tag: 'Projects', auth: SESSION, req: ['FR-003'],
    summary: 'Archive a Project', th: 'เก็บถาวรโปรเจกต์',
    description: 'Soft-deletes the Project; requires write authority over its Business.',
    success: { status: 200, schema: zResult, description: 'The archived Project.' },
    errors: [401, 403, 404, 409, 500, 503],
  },
  // ---- Workstreams and work items
  {
    method: 'get', path: '/api/workstreams', tag: 'Work', auth: SESSION, req: ['FR-004'],
    summary: 'List Workstreams', th: 'รายการ Workstream',
    description: 'Scoped list; a non-operator caller must pass `projectId` or have a visible Business.',
    query: z.object({ projectId: z.string().optional(), businessId: z.string().optional(), executionMode: z.enum(EXECUTION_MODES).optional() }),
    success: { status: 200, schema: z.array(zWorkstream), description: 'Workstreams in scope.' },
    errors: [401, 403, 404, 500, 503],
  },
  {
    method: 'post', path: '/api/workstreams', tag: 'Work', auth: SESSION, req: ['FR-004'],
    summary: 'Create a Workstream', th: 'สร้าง Workstream',
    description: 'A Workstream carries an execution mode and progress strategy for its work items.',
    body: zWorkstreamInput, bodyExample: { projectId: 'cm0project1', name: 'Build', executionMode: EXECUTION_MODES[0] },
    success: { status: 200, schema: zWorkstream, description: 'The created Workstream.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'patch', path: '/api/workstreams/{id}', tag: 'Work', auth: SESSION, req: ['FR-004'],
    summary: 'Update a Workstream', th: 'แก้ไข Workstream',
    description: 'Partial update.',
    body: zWorkstreamUpdate, bodyExample: { status: 'ACTIVE' },
    success: { status: 200, schema: zWorkstream, description: 'The updated Workstream.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'get', path: '/api/work', tag: 'Work', auth: SESSION, req: ['FR-005'],
    summary: 'List work items', th: 'รายการงาน (work items)',
    description: 'A Project or Workstream scope is required unless the caller is an installation operator. `release=1` adds a per-item handoff release DTO.',
    query: z.object({
      projectId: z.string().optional(), workstreamId: z.string().optional(), businessId: z.string().optional(),
      executionMode: z.enum(EXECUTION_MODES).optional(), subtype: z.string().optional(),
      status: z.enum(WORK_STATUSES).optional(), q: z.string().optional(),
    }),
    success: { status: 200, schema: z.object({ items: z.array(zWorkItem), limit: z.number().int().positive(), truncated: z.boolean() }), description: 'Bounded page of work items in scope; `truncated` is true when more rows exist than `limit`.' },
    errors: [401, 403, 404, 500, 503],
  },
  {
    method: 'post', path: '/api/work', tag: 'Work', auth: SESSION, req: ['FR-005', 'FR-072'],
    summary: 'Create a work item', th: 'สร้างงาน (work item)',
    description: 'Requires write authority over the Workstream’s Business. `code` is generated when omitted; a `containerId` must belong to the same Workstream.',
    body: zWorkItemInput, bodyExample: { workstreamId: 'cm0workstream1', subtype: 'TASK', title: 'Draft the launch brief', status: 'PLANNED' },
    success: { status: 200, schema: zWorkItem, description: 'The created work item.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'patch', path: '/api/work/{id}', tag: 'Work', auth: SESSION, req: ['FR-005'],
    summary: 'Update a work item', th: 'แก้ไขงาน',
    description: 'Partial update; held work (unsatisfied predecessors) is refused with 409.',
    body: zWorkItemUpdate, bodyExample: { status: 'IN_PROGRESS' },
    success: { status: 200, schema: zWorkItem, description: 'The updated work item.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
  {
    method: 'delete', path: '/api/work/{id}', tag: 'Work', auth: SESSION, req: ['FR-005'],
    summary: 'Archive a work item', th: 'เก็บถาวรงาน',
    description: 'Soft-deletes the work item.',
    success: { status: 200, schema: zResult, description: 'The archived work item.' },
    errors: [401, 403, 404, 409, 500, 503],
  },
  // ---- Products
  {
    method: 'get', path: '/api/inventory/products', tag: 'Products', auth: SESSION, req: ['FR-154'],
    summary: 'List Products (SKUs) of a Business', th: 'รายการสินค้า (SKU) ของธุรกิจ',
    description: 'Business visibility plus the inventory domain are required; archived rows only on request.',
    query: z.object({
      businessId: z.string().describe('Required.'), productMasterId: z.string().optional(),
      includeArchived: z.enum(['true', 'false']).optional(), stockPolicy: z.string().optional(),
      status: z.string().optional(), nature: z.string().optional(),
    }),
    success: { status: 200, schema: z.array(zProduct), description: 'Products of the Business.' },
    errors: [400, 401, 404, 500, 503],
  },
  {
    method: 'post', path: '/api/inventory/products', tag: 'Products', auth: SESSION, req: ['FR-154', 'FR-201'],
    summary: 'Create a Product (SKU)', th: 'สร้างสินค้า (SKU)',
    description: 'Requires manager authority. The SKU’s stock policy is derived from its Product Master’s nature; a duplicate variant or lookalike is refused (409) unless `allowLookalike` is set.',
    body: zCreateProduct, bodyExample: { businessId: 'cm0business1', code: 'SKU-TEE-RED-M', productMasterId: 'cm0master1', name: 'T-shirt red M', unit: 'EA' },
    success: { status: 200, schema: zProduct, description: 'The created Product.' },
    errors: [400, 401, 404, 409, 422, 500, 503],
    errorText: { 422: 'PRODUCT_MASTER_NOT_FOUND or a stock-policy refusal for the master’s nature.' },
  },
  {
    method: 'patch', path: '/api/inventory/products/{id}', tag: 'Products', auth: SESSION, req: ['FR-154'],
    summary: 'Edit, archive or merge a Product', th: 'แก้ไข/เก็บถาวร/รวมสินค้า',
    description: 'A versioned action: `action` selects UPDATE, MERGE or a lifecycle action; `version` is the compare-and-swap token. Archive is an action, never a DELETE.',
    body: zProductAction, bodyExample: { action: 'UPDATE', version: 1, fields: { name: 'T-shirt red M (2026)' } },
    success: { status: 200, schema: zProduct, description: 'The updated Product.' },
    errors: [400, 401, 404, 409, 422, 500, 503],
  },
  // ---- Customers
  {
    method: 'post', path: '/api/crm/customers/{customerId}/consent', tag: 'Customers', auth: SESSION, req: ['FR-103'],
    summary: 'Record a Customer’s PDPA consent decision', th: 'บันทึกความยินยอม PDPA ของลูกค้า',
    description: 'A Business owner attests GRANTED or DECLINED. A decline erases existing processing projections. Audited; the actor comes from the session.',
    body: zRecordCustomerConsent, bodyExample: { businessId: 'cm0business1', status: 'GRANTED', note: 'Asked in store' },
    success: { status: 200, schema: zResult, description: 'Consent summary: status, memory erasure status, who recorded it and when.' },
    errors: [400, 401, 403, 404, 500, 503],
  },
  // ---- LINE OA
  {
    method: 'get', path: '/api/line-oa/accounts', tag: 'LINE OA', auth: SESSION, req: ['FR-146'],
    summary: 'List LINE OA accounts of a Business', th: 'รายการบัญชี LINE OA ของธุรกิจ',
    description: 'Each account carries computed health. Business visibility plus the line-oa domain are required.',
    query: z.object({ businessId: z.string().describe('Required.'), includeArchived: z.enum(['true', 'false']).optional() }),
    success: { status: 200, schema: z.object({ businessId: z.string(), accounts: z.array(zLineOaAccount) }), description: 'LINE OA accounts of the Business.' },
    errors: [400, 401, 404, 500, 503],
  },
  {
    method: 'post', path: '/api/line-oa/accounts', tag: 'LINE OA', auth: SESSION, req: ['FR-146', 'FR-225'],
    summary: 'Connect an existing LINE connection as an account', th: 'เชื่อมต่อบัญชี LINE OA',
    description: 'Needs publisher authority (Business OWNER or LINE_OA_PUBLISHER). Creates the account as DRAFT from a connection previously stored by POST /api/line-oa/connections.',
    body: zConnectLineOaAccount, bodyExample: { businessId: 'cm0business1', integrationConnectionId: 'cm0conn1', code: 'main-oa', displayName: 'Acme official' },
    success: { status: 200, schema: zLineOaAccount, description: 'The created account (DRAFT).' },
    errors: [400, 401, 404, 409, 500, 503],
  },
  {
    method: 'get', path: '/api/line-oa/accounts/{id}', tag: 'LINE OA', auth: SESSION, req: ['FR-146'],
    summary: 'Read one LINE OA account', th: 'อ่านบัญชี LINE OA',
    description: 'Visible only inside the caller’s Business scope.',
    success: { status: 200, schema: zLineOaAccount, description: 'The account with computed health.' },
    errors: [401, 404, 500, 503],
  },
  {
    method: 'patch', path: '/api/line-oa/accounts/{id}', tag: 'LINE OA', auth: SESSION, req: ['FR-146'],
    summary: 'Run a versioned account action', th: 'ดำเนินการกับบัญชี (pause/resume/archive ฯลฯ)',
    description: 'Pause, resume, archive, set default and the configuration actions all travel as `action` with the last-read `version`. A stale version is a 409, never last-writer-wins.',
    body: zLineOaAccountAction, bodyExample: { action: 'PAUSE', version: 3 },
    success: { status: 200, schema: zLineOaAccount, description: 'The updated account.' },
    errors: [400, 401, 403, 404, 409, 500, 503],
  },
]

export const CUSTOMER_SURFACE_KEYS = new Set(CUSTOMER_SURFACE_OPERATIONS.map(entry => `${entry.method} ${entry.path}`))

// --------------------------------------------------------------------- register

/**
 * Register every catalog entry on the OpenAPI registry. Helpers are injected by
 * openapi.js, which owns the shared `json()` / `zError` / path-parameter shapes.
 */
export function registerCustomerSurface(registry, { zError, json, pathParameters }) {
  for (const entry of CUSTOMER_SURFACE_OPERATIONS) {
    const writes = entry.method !== 'get'
    const csrfHeader = entry.csrf ? [{
      name: 'X-CSRF-Token', in: 'header', required: true, schema: { type: 'string', minLength: 1 },
      description: 'Session-bound token from GET /api/auth/csrf.',
    }] : []
    const responses = {
      [entry.success.status]: {
        ...json(entry.success.schema, entry.success.description),
        ...(entry.success.example !== undefined
          ? { content: { 'application/json': { schema: entry.success.schema, example: entry.success.example } } }
          : {}),
        ...(entry.cookie ? { headers: { 'Set-Cookie': { schema: { type: 'string' }, description: 'HttpOnly signed session cookie.' } } } : {}),
      },
    }
    for (const status of entry.errors) {
      const schema = entry.errorSchemas?.[status]
        ?? (status === 500 ? zInternalError : status === 403 && writes ? z.union([zError, zApiWriteCsrfError]) : zError)
      responses[status] = {
        ...json(schema, entry.errorText?.[status] ?? E[status]),
        ...(status === 500 ? { headers: { 'X-Request-ID': { schema: { type: 'string', format: 'uuid' } }, 'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } } } } : {}),
        ...(status === 429 ? { headers: { 'Retry-After': { schema: { type: 'integer', minimum: 1 } } } } : {}),
      }
    }
    registry.registerPath({
      method: entry.method,
      path: entry.path,
      summary: entry.summary,
      description: `${entry.description}\n\nAuthentication: ${entry.auth === PUBLIC ? 'none' : 'session cookie'}.${writes && entry.auth === SESSION ? ' Browser-session writes also need an Origin header equal to the configured application origin.' : ''}`,
      tags: [entry.tag],
      security: entry.auth === PUBLIC ? [] : [{ SessionAuth: [] }],
      parameters: [...pathParameters(entry.path), ...csrfHeader],
      request: {
        ...(entry.query ? { query: entry.query } : {}),
        ...(entry.body ? { body: { required: true, content: { 'application/json': { schema: entry.body, example: entry.bodyExample } } } } : {}),
      },
      responses,
      'x-zuri-contract': 'customer-surface/v1',
      'x-zuri-requirements': entry.req,
      'x-summary-th': entry.th,
    })
  }
}

export const CUSTOMER_SURFACE_TAGS = [
  { name: 'Health', description: 'Unauthenticated liveness' },
  { name: 'Auth', description: 'Sign-up, sign-in, sessions and the current viewer' },
  { name: 'Onboarding', description: 'Profile and first Workspace for a new person' },
  { name: 'Workspaces', description: 'Workspace maintenance' },
  { name: 'Projects', description: 'Projects within a Business or Workspace' },
  { name: 'Work', description: 'Workstreams and work items' },
  { name: 'Products', description: 'Product / SKU catalogue of a Business' },
  { name: 'Customers', description: 'Customer consent (PDPA)' },
  { name: 'LINE OA', description: 'LINE Official Account Studio accounts' },
]
