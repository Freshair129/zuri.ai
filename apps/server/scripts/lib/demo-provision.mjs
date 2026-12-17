// @req FR-016 — gives ONE existing, self-signed-up account a labelled demo tenant it owns, so a customer demo
//   does not stop in the waiting room.
// @spec FR-120, BR-016, SEC-008, FR-074(c), NFR-007, ADR-057 — signup authority is unchanged: this is an
//   operator-run, local-only script that goes through the same services a founder uses
//   (createOnboardingWorkspace, createBusinessInGroup), never a new route or a widened signup.
// @tested tests/integration/demo-provision.test.js
//
// Data + orchestration only. It never reads the environment, never prints, and never connects on its own:
// the caller passes the Prisma client. The CLI (scripts/demo-provision.mjs) owns the target guard and output.
//
// Idempotent by stable identity: the Business code is derived from the Person code, so a second run finds
// the same Business and creates nothing. It never creates, renames or deletes a Person, never touches a
// credential, and never edits a profile (an incomplete profile is a refusal, not something to invent).
import { createOnboardingWorkspace } from '../../src/modules/identity/onboarding-service.js'
import { resolveViewer } from '../../src/modules/identity/resolve-viewer.js'
import { createBusinessInGroup } from '../../src/modules/project-manager/application/scope-service.js'
import { recordAudit } from '../../src/modules/project-manager/application/audit.js'

export const DEMO_PROVISION_LABEL = '(ข้อมูลตัวอย่าง)'
export const DEMO_PROVISION_PORTFOLIO_NAME = `กลุ่มธุรกิจสาธิต ${DEMO_PROVISION_LABEL}`
export const DEMO_PROVISION_BUSINESS_NAME = `ธุรกิจสาธิต ${DEMO_PROVISION_LABEL}`
export const DEMO_PROVISION_WORKSPACE_NAME = `พื้นที่ทำงานสาธิต ${DEMO_PROVISION_LABEL}`

export const demoProvisionBusinessCode = (personCode) => `DEMO-PROV-${personCode}`

// What a run does and does not leave behind, in plain English for the operator. Kept next to the
// code that creates it so the printed text cannot drift from the writes above. It is the same for
// every status except the first line, which says whether anything was (or would be) written.
const CREATED_ROWS = [
  'a Workspace group (Portfolio) owned by the account',
  'a Tenant and one Business named with "(ข้อมูลตัวอย่าง)", code DEMO-PROV-<person code>',
  'one empty starter Space (Workspace) inside that Business',
  'the account\'s tenant-wide OWNER membership',
  'the standard Business template snapshot and default agent configuration every new Business gets',
  'one audit event (DEMO_TENANT_PROVISIONED)',
]
const NOT_CREATED_ROWS = [
  'projects, workstreams or work items',
  'staff, customers, products, stock, KPIs, goals or any other sample rows',
  'a Person, password or profile (the account must already exist and have a completed profile)',
]
const NEXT_STEP_ROWS = [
  'Sign in as that account, open /projects and create the first project with the wizard (it will show "เริ่มจากเป้าหมาย").',
  'On a build without the wizard-codes change, a Thai-only project name gets a generic code: put a Latin (A-Z, 0-9) token in the project and workstream names.',
  'For sample data run `npm run demo:seed` separately (see docs/deployment/demo-data-seed.md).',
]

/**
 * Plain-English lines describing the outcome of {@link runDemoProvision}.
 * @param {{mode:'dry-run'|'apply', status:'created'|'would-create'|'already-provisioned'}} result
 * @returns {string[]}
 */
export function describeProvisionOutcome(result) {
  const headline = result.status === 'created'
    ? 'APPLIED: created the following (nothing else was written):'
    : result.status === 'would-create'
      ? 'DRY RUN: nothing was written. With --apply it would create:'
      : 'ALREADY PROVISIONED: nothing was written. This account already owns:'
  return [
    headline,
    ...CREATED_ROWS.map((row) => `  + ${row}`),
    'NOT created (this command adds no data):',
    ...NOT_CREATED_ROWS.map((row) => `  - ${row}`),
    'Next step:',
    ...NEXT_STEP_ROWS.map((row, index) => `  ${index + 1}. ${row}`),
  ]
}

function refusal(code, status = 409) {
  return Object.assign(new Error(code), { status, code })
}

/**
 * Provision (apply) or plan (dry run) a demo tenant for an existing account.
 *
 * @param {object} input
 * @param {object} input.db Prisma client
 * @param {string} input.email e-mail of an account that already signed up
 * @param {boolean} [input.apply]
 * @returns {Promise<{mode:'dry-run'|'apply', status:'created'|'would-create'|'already-provisioned', ids:Record<string,string|null>}>}
 */
export async function runDemoProvision({ db, email, apply = false } = {}) {
  if (!db) throw refusal('DEMO_PROVISION_DB_REQUIRED', 500)
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw refusal('DEMO_PROVISION_EMAIL_INVALID', 400)

  // ---- 1. The account must already exist: provisioning never creates or edits a Person -----------
  const matches = await db.person.findMany({ where: { email: normalized }, select: { id: true, code: true, profileCompletedAt: true, accessDisabledAt: true } })
  if (matches.length === 0) throw refusal('DEMO_PROVISION_ACCOUNT_NOT_FOUND', 404)
  if (matches.length > 1) throw refusal('DEMO_PROVISION_EMAIL_AMBIGUOUS')
  const person = matches[0]
  if (person.accessDisabledAt) throw refusal('DEMO_PROVISION_ACCOUNT_DISABLED')

  const ids = { person: person.id, portfolio: null, tenant: null, business: null, workspace: null }
  const code = demoProvisionBusinessCode(person.code)

  // ---- 2. Already provisioned? Found by the stable Business code --------------------------------
  const business = await db.business.findUnique({ where: { code } })
  if (business) {
    if (!business.name.includes(DEMO_PROVISION_LABEL)) throw refusal('DEMO_PROVISION_CODE_NOT_DEMO')
    const owner = await db.membership.findFirst({
      where: { personId: person.id, tenantId: business.tenantId, role: 'OWNER', status: 'ACTIVE', businessId: null },
      select: { id: true },
    })
    if (!owner) throw refusal('DEMO_PROVISION_CODE_NOT_OWNED')
    const workspace = await db.workspace.findFirst({ where: { businessId: business.id }, orderBy: { createdAt: 'asc' }, select: { id: true } })
    return { mode: apply ? 'apply' : 'dry-run', status: 'already-provisioned', ids: { ...ids, tenant: business.tenantId, business: business.id, workspace: workspace?.id ?? null } }
  }

  // ---- 3. A completed profile is the precondition the onboarding service itself enforces ----------
  if (!person.profileCompletedAt) throw refusal('DEMO_PROVISION_PROFILE_INCOMPLETE', 403)
  if (!apply) return { mode: 'dry-run', status: 'would-create', ids }

  // ---- 4. Workspace (Portfolio) the person owns: reuse the demo one if a failed run left it ------
  const existing = await db.workspaceMembership.findFirst({
    where: { personId: person.id, role: 'OWNER', status: 'ACTIVE', portfolio: { name: DEMO_PROVISION_PORTFOLIO_NAME } },
    select: { portfolioId: true },
  })
  const portfolioId = existing?.portfolioId
    ?? (await createOnboardingWorkspace({ personId: person.id, name: DEMO_PROVISION_PORTFOLIO_NAME, db })).portfolioId
  ids.portfolio = portfolioId

  // ---- 5. Tenant + Business + Workspace + tenant-wide OWNER Membership, in one service transaction
  const viewer = await resolveViewer({ principalId: person.id, db })
  const made = await createBusinessInGroup({
    name: DEMO_PROVISION_BUSINESS_NAME, code, portfolioId, workspaceName: DEMO_PROVISION_WORKSPACE_NAME,
  }, { viewer, db })
  ids.tenant = made.business.tenantId
  ids.business = made.business.id
  ids.workspace = made.workspace.id

  await recordAudit(db, {
    entityType: 'PERSON', entityId: person.id, action: 'DEMO_TENANT_PROVISIONED', actorId: person.id,
    payload: { via: 'demo-provision', businessId: made.business.id, businessCode: code },
  })
  return { mode: 'apply', status: 'created', ids }
}
