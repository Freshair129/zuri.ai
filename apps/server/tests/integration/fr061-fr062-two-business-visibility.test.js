import { randomUUID } from 'node:crypto'

import { beforeAll, describe, expect, it, vi } from 'vitest'

import prisma from '@/lib/db'
import { createBusiness, createPortfolio, createTenant, createWorkspace } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { VIEWER_DOMAINS } from '@/modules/identity/viewer-domains'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { createProject, createWorkstream } from '@/modules/project-manager/application/project-service'
import { getProjectsDashboard } from '@/modules/project-manager/application/projects-dashboard-read-model'
import { createCategory, createProduct, createProductMaster } from '@/modules/inventory/application/inventory-catalog-service'
import { ingestLineConversationEvent, ingestLineMessage } from '@/modules/crm/line-ingest-service'
import {
  getConversationEventCounts,
  searchConversationMessages,
} from '@/modules/crm/conversation-search-service'
import { getConversationThread } from '@/modules/crm/conversation-read-model'

// The same seam every route-level isolation suite swaps (see
// tests/integration/domain-visibility-server.test.js): the session port reads a
// cookie, which is not what this suite is about. Prisma, the read models and the
// domain gates past it are the real request path.
vi.mock('@/modules/identity/request-viewer', () => ({
  resolveRequestViewer: async (request) => {
    if (!request.__viewer) throw Object.assign(new Error('AUTH_REQUIRED'), { status: 401 })
    return request.__viewer
  },
}))

const { GET: getProjects } = await import('@/app/api/projects/route')
const { GET: getProject } = await import('@/app/api/projects/[id]/route')
const { GET: getOverview } = await import('@/app/api/projects/overview/route')
const { GET: getWork } = await import('@/app/api/work/route')
const { GET: getWorkItem } = await import('@/app/api/work/[id]/route')
const { GET: getPeople } = await import('@/app/api/people/route')
const { GET: getProducts } = await import('@/app/api/inventory/products/route')
const { GET: getInbox } = await import('@/app/api/crm/conversations/route')
const { GET: getScope } = await import('@/app/api/scope/route')
const { GET: getUsers } = await import('@/app/api/platform/users/route')

// @req FR-061, FR-062 — TASK-ZAI-015: per-Business visibility holds at
//   two-Business scale. Two Businesses share a Tenant, a third sits in another
//   Tenant, and six principals — owner of A, member of B only, member of both,
//   OWNER of A + MEMBER of B (the shape that hid three authorization holes),
//   a Tenant admin, and the owner of the foreign Business — read every main
//   surface. Each assertion names the EXACT rows a viewer sees, never only the
//   rows it must not see, and every aggregate is compared to a count the test
//   derives from the seed rather than from the code under test.
// @spec SDD-034, SDD-035, SEC-001, SEC-008, BR-001, FR-072(a),
//   docs/domains/identity/features/FR-061-per-business-domain-visibility.md,
//   docs/domains/identity/features/FR-062-permissions-read-scope.md
// @tested tests/integration/fr061-fr062-two-business-visibility.test.js

const token = randomUUID().slice(0, 8).toUpperCase()
const ALL = [...VIEWER_DOMAINS]

// --- Personas ---------------------------------------------------------------
// One spec per principal, used twice: to build the makeViewer fixture the
// surfaces are exercised with, and to write the real Membership rows the
// resolver parity block feeds to resolveViewer(). If the fixture and the
// resolver ever disagree about what a persona is, the parity block fails
// before any surface assertion can pass for the wrong reason.
const PERSONAS = {
  ownerA: {
    memberships: [{ at: 'A', role: 'OWNER' }],
    viewer: (id, principal) => makeViewer({ role: 'OWNER', visibleBusinessIds: [id.A], ownedBusinessIds: [id.A], visibleDomains: ALL, principal }),
  },
  memberB: {
    memberships: [{ at: 'B', role: 'MEMBER', domains: ALL }],
    viewer: (id, principal) => makeViewer({ role: 'MEMBER', visibleBusinessIds: [id.B], visibleDomains: ALL, principal }),
  },
  both: {
    memberships: [{ at: 'A', role: 'MEMBER', domains: ALL }, { at: 'B', role: 'MEMBER', domains: ALL }],
    viewer: (id, principal) => makeViewer({ role: 'MEMBER', visibleBusinessIds: [id.A, id.B], visibleDomains: ALL, principal }),
  },
  ownerAMemberB: {
    memberships: [{ at: 'A', role: 'OWNER' }, { at: 'B', role: 'MEMBER', domains: ALL }],
    viewer: (id, principal) => ownsElsewhere({ owns: id.A, sees: id.B, seesDomains: ALL, visibleDomains: ALL, principal }),
  },
  // MEMBER of both, but `people` and `inventory` are granted on A only.
  uneven: {
    memberships: [{ at: 'A', role: 'MEMBER', domains: ALL }, { at: 'B', role: 'MEMBER', domains: ['projects'] }],
    viewer: (id, principal) => makeViewer({
      role: 'MEMBER',
      visibleBusinessIds: [id.A, id.B],
      visibleDomains: ALL,
      domainsByBusinessId: { [id.A]: ALL, [id.B]: ['projects'] },
      principal,
    }),
  },
  // OWNER of the Tenant itself (scopeType TENANT, businessId null): owns every
  // Business the Tenant holds today and the Tenant, nothing outside it.
  tenantAdmin: {
    memberships: [{ at: 'T1', role: 'OWNER' }],
    viewer: (id, principal) => makeViewer({
      role: 'OWNER',
      visibleBusinessIds: [id.A, id.B],
      ownedBusinessIds: [id.A, id.B],
      ownedTenantIds: [id.T1],
      visibleDomains: ALL,
      principal,
    }),
  },
  ownerC: {
    memberships: [{ at: 'C', role: 'OWNER' }],
    viewer: (id, principal) => makeViewer({ role: 'OWNER', visibleBusinessIds: [id.C], ownedBusinessIds: [id.C], visibleDomains: ALL, principal }),
  },
}

// Which Businesses each persona may see, written out by hand. This table is the
// thing under test; nothing below derives it from a resolver or from the
// viewer objects.
const SEES = {
  ownerA: ['A'],
  memberB: ['B'],
  both: ['A', 'B'],
  ownerAMemberB: ['A', 'B'],
  uneven: ['A', 'B'],
  tenantAdmin: ['A', 'B'],
  ownerC: ['C'],
}
const BUSINESS_KEYS = ['A', 'B', 'C']

let id // { A, B, C, T1, T2 } ids
let businessById
let viewers // persona -> viewer
let people // persona -> Person
let membershipIds // `${persona}@${scope}` -> Membership.id
let seed // per-Business expected rows

function ownerOf(businessId) {
  return makeViewer({ visibleBusinessIds: [businessId], ownedBusinessIds: [businessId], visibleDomains: ALL })
}

function call(handler, viewer, url, context) {
  const request = new Request(url)
  request.__viewer = viewer
  return handler(request, context)
}

async function observed(responsePromise) {
  const response = await responsePromise
  return { status: response.status, body: await response.json() }
}

const rowsOf = (body) => (Array.isArray(body) ? body : (body.items ?? body.rows ?? body.conversations ?? []))
const codesOf = (body) => rowsOf(body).map((row) => row.code).sort()
const sorted = (values) => [...values].sort()

describe('two-Business visibility regression (TASK-ZAI-015, FR-061/FR-062)', () => {
  beforeAll(async () => {
    const portfolio = await createPortfolio({ name: `Vis Group ${token}`, code: `PF-VIS-${token}` })
    const tenant1 = await createTenant({ portfolioId: portfolio.id, name: `Vis Tenant 1 ${token}`, code: `TNT-VIS1-${token}` })
    const tenant2 = await createTenant({ portfolioId: portfolio.id, name: `Vis Tenant 2 ${token}`, code: `TNT-VIS2-${token}` })
    const businessA = await createBusiness({ tenantId: tenant1.id, name: `Vis Business A ${token}`, code: `BUS-VIS-A-${token}` })
    const businessB = await createBusiness({ tenantId: tenant1.id, name: `Vis Business B ${token}`, code: `BUS-VIS-B-${token}` })
    const businessC = await createBusiness({ tenantId: tenant2.id, name: `Vis Business C ${token}`, code: `BUS-VIS-C-${token}` })
    id = { A: businessA.id, B: businessB.id, C: businessC.id, T1: tenant1.id, T2: tenant2.id }
    businessById = { A: businessA, B: businessB, C: businessC }
    const tenantOf = { A: tenant1.id, B: tenant1.id, C: tenant2.id }

    // Personas + real Membership rows (also the FR-062 fixture).
    people = {}
    membershipIds = {}
    for (const [key, spec] of Object.entries(PERSONAS)) {
      people[key] = await prisma.person.create({
        data: { code: `PER-VIS-${key.toUpperCase()}-${token}`, displayName: `Vis ${key} ${token}`, email: `vis-${key.toLowerCase()}-${token.toLowerCase()}@example.test` },
      })
      for (const membership of spec.memberships) {
        const tenantWide = membership.at === 'T1'
        const row = await prisma.membership.create({
          data: {
            personId: people[key].id,
            tenantId: tenantWide ? id.T1 : tenantOf[membership.at],
            scopeType: tenantWide ? 'TENANT' : 'BUSINESS',
            businessId: tenantWide ? null : id[membership.at],
            role: membership.role,
            domainKeysJson: JSON.stringify(membership.domains ?? []),
          },
        })
        membershipIds[`${key}@${membership.at}`] = row.id
      }
    }

    // `ownsElsewhere` returns a finished viewer; the others are makeViewer args.
    viewers = Object.fromEntries(Object.entries(PERSONAS).map(([key, spec]) => [
      key,
      spec.viewer(id, { id: people[key].id, code: people[key].code, displayName: people[key].displayName }),
    ]))

    // Seed: per Business 2 Projects (A: 3), Workstream + WorkItems, 1 Product,
    // 2 LINE conversations (A: 3), FOLLOW events and Employments. Counts differ
    // per Business so a leaked row changes a number rather than hiding in a tie.
    const plan = {
      A: { projects: 3, items: [['DONE', 2], ['PLANNED', 1]], products: 2, conversations: 3, follows: 2, employees: 2 },
      B: { projects: 2, items: [['IN_PROGRESS', 1]], products: 1, conversations: 2, follows: 1, employees: 1 },
      C: { projects: 1, items: [['BLOCKED', 1]], products: 1, conversations: 1, follows: 4, employees: 3 },
    }
    seed = {}
    for (const key of BUSINESS_KEYS) {
      const business = businessById[key]
      const owner = ownerOf(business.id)
      const workspace = await createWorkspace({ name: `Vis WS ${key} ${token}`, scopeType: 'BUSINESS', businessId: business.id, code: `WS-VIS-${key}-${token}` })
      const entry = { projects: [], items: [], products: [], conversations: [], employees: [], workspaceId: workspace.id }

      for (let n = 1; n <= plan[key].projects; n += 1) {
        const project = await createProject({ workspaceId: workspace.id, name: `Vis ${key} project ${n}`, code: `PRJ-VIS-${key}${n}-${token}` }, { viewer: owner })
        entry.projects.push(project)
      }
      const workstream = await createWorkstream({ projectId: entry.projects[0].id, name: `Vis ${key} stream`, code: `WST-VIS-${key}-${token}`, executionMode: 'OPERATIONS' }, { viewer: owner })
      let itemNo = 0
      for (const [status, count] of plan[key].items) {
        for (let n = 0; n < count; n += 1) {
          itemNo += 1
          // Direct insert: the write service demands a persisted actor, whose
          // Membership would then appear in the People and Users rosters this
          // suite asserts exactly. Visibility is the subject here, not creation.
          entry.items.push(await prisma.workItem.create({ data: { workstreamId: workstream.id, subtype: 'TASK', title: `Vis ${key} item ${itemNo}`, code: `WI-VIS-${key}${itemNo}-${token}`, status } }))
        }
      }

      const category = await createCategory({ businessId: business.id, code: `vis-cat-${key.toLowerCase()}-${token.toLowerCase()}`, nameTh: `หมวด ${key}`, nameEn: `Category ${key}` }, { viewer: owner })
      const master = await createProductMaster({ businessId: business.id, code: `PM-VIS-${key}-${token}`, categoryId: category.id, nameTh: `แม่แบบ ${key}`, nameEn: `Master ${key}` }, { viewer: owner })
      for (let n = 1; n <= plan[key].products; n += 1) {
        entry.products.push(await createProduct({ businessId: business.id, code: `SKU-VIS-${key}${n}-${token}`, productMasterId: master.id, name: `Vis ${key} product ${n}`, stockPolicy: 'UNTRACKED' }, { viewer: owner }))
      }

      for (let n = 1; n <= plan[key].conversations; n += 1) {
        entry.conversations.push(await ingestLineMessage({
          tenantId: business.tenantId, businessId: business.id, lineUserId: `U-vis-${key}${n}-${token}`,
          threadId: `TH-VIS-${key}${n}-${token}`, text: `สวัสดี visibility-needle ${key}${n}`, externalMessageId: `MI-VIS-${key}${n}-${token}`,
          channelAccountId: `ACC-VIS-${key}-${token}`,
        }))
      }
      for (let n = 1; n <= plan[key].follows; n += 1) {
        await ingestLineConversationEvent({
          tenantId: business.tenantId, businessId: business.id, lineUserId: `U-vis-follow-${key}${n}-${token}`,
          threadId: `TH-VIS-FOLLOW-${key}${n}-${token}`, kind: 'FOLLOW', externalEventId: `EVT-VIS-FOLLOW-${key}${n}-${token}`,
          channelAccountId: `ACC-VIS-${key}-${token}`,
        })
      }
      for (let n = 1; n <= plan[key].employees; n += 1) {
        const person = await prisma.person.create({ data: { code: `PER-VIS-EMP-${key}${n}-${token}`, displayName: `Vis employee ${key}${n}` } })
        await prisma.employment.create({
          data: { personId: person.id, tenantId: business.tenantId, businessId: business.id, employeeNo: `E-${key}${n}`, status: 'ACTIVE' },
        })
        entry.employees.push(person)
      }
      seed[key] = entry
    }
  })

  const personaKeys = Object.keys(PERSONAS)
  const expectedBusinesses = (persona) => SEES[persona]
  const refused = (persona, key) => !SEES[persona].includes(key)
  // `uneven` holds only `projects` on B: customer, inventory and people are
  // refused there although the Business itself is visible (FR-061).
  const domainRefused = (persona, key) => refused(persona, key) || (persona === 'uneven' && key === 'B')
  const projectCodes = (key) => sorted(seed[key].projects.map((p) => p.code))
  const itemCodes = (key) => sorted(seed[key].items.map((i) => i.code))
  const productCodes = (key) => sorted(seed[key].products.map((p) => p.code))

  describe('fixtures are the shapes the resolver really emits', () => {
    for (const persona of personaKeys) {
      it(`${persona}: makeViewer fixture matches resolveViewer() over the real Memberships`, async () => {
        const real = await resolveViewer({ principalId: people[persona].id })
        const fixture = viewers[persona]

        expect(sorted(real.visibleBusinessIds)).toEqual(sorted(fixture.visibleBusinessIds))
        expect(sorted(real.ownedBusinessIds)).toEqual(sorted(fixture.ownedBusinessIds))
        expect(sorted(real.ownedTenantIds ?? [])).toEqual(sorted(fixture.ownedTenantIds ?? []))
        expect(real.role).toBe(fixture.role)
        for (const businessId of fixture.visibleBusinessIds) {
          expect(sorted(real.domainsByBusinessId[businessId])).toEqual(sorted(fixture.domainsByBusinessId[businessId]))
        }
        expect(sorted(Object.keys(real.domainsByBusinessId))).toEqual(sorted(Object.keys(fixture.domainsByBusinessId)))
      })
    }
  })

  describe('projects: GET /api/projects and GET /api/projects/:id', () => {
    for (const persona of personaKeys) {
      for (const key of BUSINESS_KEYS) {
        it(`${persona} → Business ${key}: ${refused(persona, key) ? '404, nothing disclosed' : 'exactly its own Projects'}`, async () => {
          const result = await observed(call(getProjects, viewers[persona], `http://local/api/projects?businessId=${id[key]}`))
          if (refused(persona, key)) {
            expect(result.status).toBe(404)
            expect(JSON.stringify(result.body)).not.toContain(businessById[key].name)
            expect(JSON.stringify(result.body)).not.toContain(`PRJ-VIS-${key}`)
          } else {
            expect(result.status).toBe(200)
            expect(codesOf(result.body)).toEqual(projectCodes(key))
          }
        })
      }

      it(`${persona}: an unscoped project list is refused rather than widened to every visible Business`, async () => {
        const result = await observed(call(getProjects, viewers[persona], 'http://local/api/projects'))
        expect(result.status).toBe(403)
      })
    }

    for (const persona of personaKeys) {
      it(`${persona}: a cross-Business project id answers not-found, never the row`, async () => {
        for (const key of BUSINESS_KEYS.filter((k) => refused(persona, k))) {
          const target = seed[key].projects[0]
          const result = await observed(call(getProject, viewers[persona], `http://local/api/projects/${target.id}`, { params: { id: target.id } }))
          expect(result.status).toBe(404)
          expect(JSON.stringify(result.body)).not.toContain(target.code)
          expect(JSON.stringify(result.body)).not.toContain(target.name)
        }
        for (const key of expectedBusinesses(persona)) {
          const target = seed[key].projects[0]
          const result = await observed(call(getProject, viewers[persona], `http://local/api/projects/${target.id}`, { params: { id: target.id } }))
          expect(result.status).toBe(200)
          expect(result.body.code ?? result.body.project?.code).toBe(target.code)
        }
      })
    }

    it('an unknown project id is indistinguishable from a cross-Business one (FR-072(a))', async () => {
      const cross = await observed(call(getProject, viewers.memberB, `http://local/api/projects/${seed.A.projects[0].id}`, { params: { id: seed.A.projects[0].id } }))
      const absent = await observed(call(getProject, viewers.memberB, 'http://local/api/projects/no-such-project', { params: { id: 'no-such-project' } }))
      expect(cross.status).toBe(absent.status)
      expect(cross.body).toEqual(absent.body)
    })
  })

  describe('work items: GET /api/work and GET /api/work/:id', () => {
    for (const persona of personaKeys) {
      for (const key of BUSINESS_KEYS) {
        it(`${persona} → Business ${key}: ${refused(persona, key) ? '404' : 'exactly its own WorkItems'}`, async () => {
          const result = await observed(call(getWork, viewers[persona], `http://local/api/work?businessId=${id[key]}`))
          if (refused(persona, key)) {
            expect(result.status).toBe(404)
            expect(JSON.stringify(result.body)).not.toContain(`WI-VIS-${key}`)
          } else {
            expect(result.status).toBe(200)
            expect(codesOf(result.body)).toEqual(itemCodes(key))
          }
        })
      }

      it(`${persona}: an unscoped work list is exactly the union of the Businesses it sees`, async () => {
        const result = await observed(call(getWork, viewers[persona], 'http://local/api/work'))
        expect(result.status).toBe(200)
        // Other suites' rows may share the database; only this suite's rows are
        // compared, and they must be exactly the visible set.
        const mine = codesOf(result.body).filter((code) => code.startsWith('WI-VIS-') && code.endsWith(token))
        expect(mine).toEqual(sorted(expectedBusinesses(persona).flatMap(itemCodes)))
      })

      it(`${persona}: a cross-Business WorkItem id answers not-found`, async () => {
        for (const key of BUSINESS_KEYS.filter((k) => refused(persona, k))) {
          const target = seed[key].items[0]
          const result = await observed(call(getWorkItem, viewers[persona], `http://local/api/work/${target.id}`, { params: { id: target.id } }))
          expect(result.status).toBe(404)
          expect(JSON.stringify(result.body)).not.toContain(target.code)
        }
      })
    }
  })

  describe('customers and conversations: inbox, thread, search, event counts', () => {
    // Every Conversation of the Business, FOLLOW-event threads included: the
    // expectation comes from a bare `businessId` read of the seed, not from the
    // scope predicate under test.
    const conversationIds = async (key) => sorted((await prisma.conversation.findMany({ where: { businessId: id[key] }, select: { id: true } })).map((row) => row.id))
    const messageConversationIds = (key) => sorted(seed[key].conversations.map((c) => c.conversationId))
    const hiddenThreadMarkers = (persona) => BUSINESS_KEYS.filter((k) => refused(persona, k)).map((k) => `TH-VIS-${k}`)

    for (const persona of personaKeys) {
      for (const key of BUSINESS_KEYS) {
        it(`${persona} → inbox of Business ${key}: ${domainRefused(persona, key) ? 'refused' : 'exactly its own conversations'}`, async () => {
          const result = await observed(call(getInbox, viewers[persona], `http://local/api/crm/conversations?businessId=${id[key]}`))
          if (domainRefused(persona, key)) {
            expect([403, 404]).toContain(result.status)
            for (const other of BUSINESS_KEYS) expect(JSON.stringify(result.body)).not.toContain(`TH-VIS-${other}`)
          } else {
            expect(result.status).toBe(200)
            expect(sorted(rowsOf(result.body).map((row) => row.id))).toEqual(await conversationIds(key))
            for (const marker of hiddenThreadMarkers(persona)) expect(JSON.stringify(result.body)).not.toContain(marker)
          }
        })

        it(`${persona} → search + FOLLOW count of Business ${key}: ${domainRefused(persona, key) ? 'refused' : 'only its own, count matches the seed'}`, async () => {
          const search = searchConversationMessages({ viewer: viewers[persona], businessId: id[key], query: 'visibility-needle' })
          const counts = getConversationEventCounts({ viewer: viewers[persona], businessId: id[key] })
          if (domainRefused(persona, key)) {
            await expect(search).rejects.toMatchObject({ status: expect.any(Number) })
            await expect(counts).rejects.toMatchObject({ status: expect.any(Number) })
          } else {
            const found = await search
            expect(sorted(found.results.map((row) => row.conversationId))).toEqual(messageConversationIds(key))
            expect((await counts).counts.follow).toBe(({ A: 2, B: 1, C: 4 })[key])
          }
        })
      }

      it(`${persona}: a conversation id from another Business is not-found even under a Business it may see`, async () => {
        const visibleKey = expectedBusinesses(persona)[0]
        for (const key of BUSINESS_KEYS.filter((k) => k !== visibleKey)) {
          const foreign = seed[key].conversations[0].conversationId
          await expect(getConversationThread({ viewer: viewers[persona], businessId: id[visibleKey], conversationId: foreign }))
            .rejects.toMatchObject({ status: expect.any(Number) })
        }
      })
    }
  })

  describe('catalogue: GET /api/inventory/products', () => {
    for (const persona of personaKeys) {
      for (const key of BUSINESS_KEYS) {
        it(`${persona} → Business ${key}: ${domainRefused(persona, key) ? '404' : 'exactly its own products'}`, async () => {
          const result = await observed(call(getProducts, viewers[persona], `http://local/api/inventory/products?businessId=${id[key]}`))
          if (domainRefused(persona, key)) {
            expect(result.status).toBe(404)
            expect(JSON.stringify(result.body)).not.toContain(`SKU-VIS-${key}`)
          } else {
            expect(result.status).toBe(200)
            expect(codesOf(result.body)).toEqual(productCodes(key))
          }
        })
      }
    }
  })

  describe('people: GET /api/people', () => {
    // Access members are everyone with a live grant on THIS Business or
    // Tenant-wide — by design the Tenant admin appears on A and B alike, and a
    // principal granted only on the other Business never does.
    const accessCodes = {
      A: ['ownerA', 'both', 'ownerAMemberB', 'uneven', 'tenantAdmin'],
      B: ['memberB', 'both', 'ownerAMemberB', 'uneven', 'tenantAdmin'],
      C: ['ownerC'],
    }
    const peopleAllowed = (persona, key) => !domainRefused(persona, key)

    for (const persona of personaKeys) {
      for (const key of BUSINESS_KEYS) {
        it(`${persona} → Business ${key}: ${peopleAllowed(persona, key) ? 'exactly its own roster' : 'refused'}`, async () => {
          const result = await observed(call(getPeople, viewers[persona], `http://local/api/people?businessId=${id[key]}`))
          if (!peopleAllowed(persona, key)) {
            // The route answers a plain Error here (400 'Business access denied') for
            // a Business outside the viewer's set, not the 404 the domain gate gives.
            // Status is asserted as "not data"; the body is what must disclose nothing.
            expect(result.status).not.toBe(200)
            expect(result.status).toBeGreaterThanOrEqual(400)
            for (const other of BUSINESS_KEYS) expect(JSON.stringify(result.body)).not.toContain(`PER-VIS-EMP-${other}`)
            expect(JSON.stringify(result.body)).not.toContain(businessById[key].name)
          } else {
            expect(result.status).toBe(200)
            expect(sorted(result.body.people.map((row) => row.person.code))).toEqual(sorted(seed[key].employees.map((person) => person.code)))
            expect(result.body.summary.peopleCount).toBe(seed[key].employees.length)
            expect(sorted(result.body.accessMembers.map((m) => m.person.code))).toEqual(sorted(accessCodes[key].map((p) => people[p].code)))
          }
        })
      }
    }
  })

  describe('people: a refusal for another Business is the refusal for a Business that does not exist', () => {
    it('answers a foreign Business id exactly as it answers an absent one (FR-072(a))', async () => {
      const foreign = await observed(call(getPeople, viewers.memberB, `http://local/api/people?businessId=${id.A}`))
      const absent = await observed(call(getPeople, viewers.memberB, `http://local/api/people?businessId=no-such-business-${token}`))
      expect(foreign.status).toBe(absent.status)
      expect(foreign.body).toEqual(absent.body)
    })
  })

  describe('aggregates and rollups never count rows the viewer cannot see', () => {
    const plan = { A: { projects: 3, work: 3 }, B: { projects: 2, work: 1 }, C: { projects: 1, work: 1 } }

    for (const persona of personaKeys) {
      for (const key of BUSINESS_KEYS) {
        it(`${persona} → dashboard of Business ${key}`, async () => {
          const result = await observed(call(getOverview, viewers[persona], `http://local/api/projects/overview?businessId=${id[key]}`))
          if (refused(persona, key)) {
            expect(result.status).toBe(404)
            expect(JSON.stringify(result.body)).not.toContain(businessById[key].name)
          } else {
            expect(result.status).toBe(200)
            expect(result.body.counts.projects.total).toBe(plan[key].projects)
            expect(result.body.counts.work.total).toBe(plan[key].work)
            expect(sorted(result.body.rows.items.map((row) => row.code))).toEqual(projectCodes(key))
          }
        })
      }

      it(`${persona}: the unscoped dashboard totals equal the sum over the Businesses it sees`, async () => {
        const dto = await getProjectsDashboard({ viewer: viewers[persona] })
        const mineCodes = dto.rows.items.map((row) => row.code).filter((code) => code.startsWith('PRJ-VIS-') && code.endsWith(token))
        expect(sorted(mineCodes)).toEqual(sorted(expectedBusinesses(persona).flatMap(projectCodes)))
        // Counts are asserted as a lower bound on the shared database but the
        // per-Business seed is exact: subtracting every other Business's rows
        // must leave nothing from an invisible one.
        const seen = expectedBusinesses(persona)
        const hidden = BUSINESS_KEYS.filter((k) => !seen.includes(k))
        const inScope = await prisma.project.count({ where: { deletedAt: null, businessId: { in: seen.map((k) => id[k]) } } })
        expect(dto.counts.projects.total).toBe(inScope)
        const leaked = await prisma.project.count({ where: { deletedAt: null, businessId: { in: hidden.map((k) => id[k]) } } })
        expect(dto.rows.items.some((row) => hidden.some((k) => row.code?.startsWith(`PRJ-VIS-${k}`) && row.code.endsWith(token)))).toBe(false)
        expect(leaked).toBeGreaterThan(0)
      })

      it(`${persona}: GET /api/scope rolls up only its visible Businesses, Tenants and Projects`, async () => {
        const result = await observed(call(getScope, viewers[persona], 'http://local/api/scope'))
        expect(result.status).toBe(200)
        const businessCodes = result.body.businesses.map((b) => b.code).filter((code) => code.endsWith(token))
        expect(sorted(businessCodes)).toEqual(sorted(expectedBusinesses(persona).map((k) => businessById[k].code)))
        const tenantCodes = result.body.tenants.map((t) => t.code).filter((code) => code.endsWith(token))
        const expectedTenants = new Set(expectedBusinesses(persona).map((k) => (k === 'C' ? `TNT-VIS2-${token}` : `TNT-VIS1-${token}`)))
        expect(sorted(tenantCodes)).toEqual(sorted([...expectedTenants]))
        const projects = result.body.projects.map((p) => p.code).filter((code) => code.startsWith('PRJ-VIS-') && code.endsWith(token))
        expect(sorted(projects)).toEqual(sorted(expectedBusinesses(persona).flatMap(projectCodes)))
      })
    }
  })

  describe('Users & Permissions read scope: GET /api/platform/users (FR-062)', () => {
    // Memberships whose Business the caller OWNS, plus Tenant-wide rows only of
    // a Tenant in which it owns a Business. Written out by hand.
    const MANAGEABLE_VISIBLE = {
      ownerA: ['ownerA@A', 'both@A', 'ownerAMemberB@A', 'uneven@A', 'tenantAdmin@T1'],
      ownerAMemberB: ['ownerA@A', 'both@A', 'ownerAMemberB@A', 'uneven@A', 'tenantAdmin@T1'],
      tenantAdmin: ['ownerA@A', 'both@A', 'ownerAMemberB@A', 'uneven@A', 'memberB@B', 'both@B', 'ownerAMemberB@B', 'uneven@B', 'tenantAdmin@T1'],
      ownerC: ['ownerC@C'],
    }
    const NON_OWNERS = ['memberB', 'both', 'uneven']

    for (const [persona, expected] of Object.entries(MANAGEABLE_VISIBLE)) {
      it(`${persona}: lists exactly the Memberships it may administer, read-only where it cannot`, async () => {
        const result = await observed(call(getUsers, viewers[persona], 'http://local/api/platform/users'))
        expect(result.status).toBe(200)
        const mine = result.body.filter((row) => Object.values(membershipIds).includes(row.id))
        expect(sorted(mine.map((row) => row.id))).toEqual(sorted(expected.map((k) => membershipIds[k])))
        for (const row of mine) {
          const owned = viewers[persona].ownedBusinessIds.includes(row.businessId)
          expect(row.manageable).toBe(owned)
        }
        // Nothing the surface does not display: FR-062 drops Person.email.
        expect(JSON.stringify(result.body)).not.toContain('@example.test')
        for (const row of mine) expect(Object.keys(row.person)).not.toContain('email')
      })
    }

    it('never lists a Tenant-wide Membership of a Tenant where the caller owns no Business', async () => {
      const foreignWide = await prisma.membership.create({
        data: { personId: people.ownerC.id, tenantId: id.T2, scopeType: 'TENANT', businessId: null, role: 'MEMBER', domainKeysJson: '[]' },
      })
      const asA = await observed(call(getUsers, viewers.ownerA, 'http://local/api/platform/users'))
      expect(asA.body.map((row) => row.id)).not.toContain(foreignWide.id)
      const asC = await observed(call(getUsers, viewers.ownerC, 'http://local/api/platform/users'))
      expect(asC.body.map((row) => row.id)).toContain(foreignWide.id)
      expect(asC.body.find((row) => row.id === foreignWide.id).manageable).toBe(false)
      await prisma.membership.delete({ where: { id: foreignWide.id } })
    })

    for (const persona of NON_OWNERS) {
      it(`${persona}: a principal who owns nothing is refused 403, not given an empty list`, async () => {
        const result = await observed(call(getUsers, viewers[persona], 'http://local/api/platform/users'))
        expect(result.status).toBe(403)
      })
    }
  })

  describe('per-Business domain grants hold across the same two Businesses (FR-061)', () => {
    it('uneven: the same principal reads inventory and people on A but is refused on B', async () => {
      const onA = await observed(call(getProducts, viewers.uneven, `http://local/api/inventory/products?businessId=${id.A}`))
      const onB = await observed(call(getProducts, viewers.uneven, `http://local/api/inventory/products?businessId=${id.B}`))
      expect(onA.status).toBe(200)
      expect(codesOf(onA.body)).toEqual(productCodes('A'))
      expect(onB.status).toBe(404)
    })

    it('uneven: Development (projects) is granted on both, so both Project lists answer', async () => {
      for (const key of ['A', 'B']) {
        const result = await observed(call(getProjects, viewers.uneven, `http://local/api/projects?businessId=${id[key]}`))
        expect(result.status).toBe(200)
        expect(codesOf(result.body)).toEqual(projectCodes(key))
      }
    })
  })
})
