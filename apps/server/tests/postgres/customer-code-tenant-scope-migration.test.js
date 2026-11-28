// @req FR-023 — Customer identity and code uniqueness follow Tenant scope.
// @spec ADR-122, ADR-057
// @tested tests/postgres/customer-code-tenant-scope-migration.test.js
//
// This test starts its own embedded PostgreSQL cluster and builds the current generated Postgres
// schema. It reconstructs the pre-D8 production index state; it does not replay the 136 earlier
// migrations. The migration file is then sent as one query, exactly as an operator would apply it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { PrismaClient } from '@zuri/prisma-postgres'
import { ingestLineMessage } from '@/modules/crm/line-ingest-service'
import { startEmbeddedPostgres } from '../helpers/embedded-postgres.js'

const ROOT = path.resolve(__dirname, '..', '..')
const MIGRATION = readFileSync(path.join(ROOT, 'supabase/migrations/20261125120000_customer_code_tenant_scope.sql'), 'utf8')
const IDS = {
  portfolio: '10000000-0000-4000-8000-000000000001',
  tenantA: '20000000-0000-4000-8000-000000000001',
  tenantB: '20000000-0000-4000-8000-000000000002',
  tenantC: '20000000-0000-4000-8000-000000000003',
}

let server, client, prisma
const columnCache = new Map()
let sequence = 0

async function insert(table, values) {
  if (!columnCache.has(table)) {
    const { rows } = await client.query(`SELECT column_name, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table])
    columnCache.set(table, rows)
  }
  const row = { ...values }
  for (const c of columnCache.get(table)) {
    if (c.column_name in row || c.is_nullable === 'YES' || c.column_default != null) continue
    sequence += 1
    row[c.column_name] = /int|numeric|float/.test(c.udt_name) ? 0 : c.udt_name === 'bool' ? false
      : /timestamp/.test(c.udt_name) ? new Date() : c.udt_name === 'bytea' ? Buffer.from([1]) : `${table}-${c.column_name}-${sequence}`
  }
  const names = Object.keys(row)
  await client.query(`INSERT INTO "${table}" (${names.map(n => `"${n}"`).join(',')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(',')})`, names.map(n => row[n]))
  return row
}

async function setupScope() {
  await insert('Portfolio', { id: IDS.portfolio, code: `PORT-${++sequence}`, name: 'Customer migration test' })
  for (const [key, code] of [['tenantA', 'TEN-CUSTOMER-A'], ['tenantB', 'TEN-CUSTOMER-B'], ['tenantC', 'TEN-CUSTOMER-C']]) {
    await insert('Tenant', { id: IDS[key], code, portfolioId: IDS.portfolio, name: code })
  }
}

async function armOldIndex() {
  await client.query('TRUNCATE TABLE "Customer" CASCADE')
  await client.query('DROP INDEX IF EXISTS "Customer_tenantId_code_key"')
  await client.query('DROP INDEX IF EXISTS "Customer_code_key"')
  await client.query('CREATE UNIQUE INDEX "Customer_code_key" ON "Customer"("code")')
}

async function armNewIndex() {
  await client.query('TRUNCATE TABLE "Customer" CASCADE')
  await client.query('DROP INDEX IF EXISTS "Customer_code_key"')
  await client.query('DROP INDEX IF EXISTS "Customer_tenantId_code_key"')
  await client.query('CREATE UNIQUE INDEX "Customer_tenantId_code_key" ON "Customer"("tenantId", "code")')
}

async function indexRows() {
  return (await client.query(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Customer' AND indexname IN ('Customer_code_key', 'Customer_tenantId_code_key') ORDER BY indexname`)).rows
}

async function expectOnlyOldIndex() {
  const rows = await indexRows()
  expect(rows).toHaveLength(1)
  expect(rows[0].indexname).toBe('Customer_code_key')
  expect(rows[0].indexdef).toMatch(/UNIQUE INDEX "Customer_code_key" ON public\."Customer" USING btree \(code\)/)
}

async function expectOnlyNewIndex() {
  const rows = await indexRows()
  expect(rows).toHaveLength(1)
  expect(rows[0].indexname).toBe('Customer_tenantId_code_key')
  expect(rows[0].indexdef).toMatch(/UNIQUE INDEX "Customer_tenantId_code_key" ON public\."Customer" USING btree \("tenantId", code\)/)
}

async function seedCustomer(tenantId, code, suffix) {
  const person = await insert('Person', { id: `person-${suffix}` })
  return insert('Customer', { id: `customer-${suffix}`, tenantId, personId: person.id, code, displayName: `Customer ${suffix}` })
}

async function customerCount(tenantId) {
  return (await prisma.customer.count({ where: { tenantId } }))
}

async function ingest(tenantId, lineUserId, threadId) {
  return ingestLineMessage({ tenantId, lineUserId, displayName: 'Shared Customer Name', threadId, text: 'hello' }, { db: prisma })
}

async function errorDetails(action) {
  try { await action(); return null } catch (error) {
    return { code: error.code, metaTarget: error.meta?.target, message: error.message }
  }
}

beforeAll(async () => {
  server = await startEmbeddedPostgres({ label: 'customer-code-tenant-scope', database: 'customer_code_tenant_scope_test' })
  const prismaCli = path.join(ROOT, 'node_modules', 'prisma', 'build', 'index.js')
  const ddl = execFileSync(process.execPath, [prismaCli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.postgres.prisma', '--script'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  client = new pg.Client({ connectionString: server.url })
  await client.connect()
  await client.query(ddl)
  prisma = new PrismaClient({ datasources: { db: { url: server.url } } })
  await setupScope()
}, 180000)

afterAll(async () => {
  try { await prisma?.$disconnect() } finally {
    try { await client?.end() } finally { await server?.stop() }
  }
}, 180000)

describe('Customer code tenant-scope migration on real PostgreSQL', () => {
  it('reconstructs the old global unique index and rejects same-code customers across tenants', async () => {
    await armOldIndex()
    await expectOnlyOldIndex()
    await seedCustomer(IDS.tenantA, 'CUS-SAME-CODE', 'old-a')
    const error = await errorDetails(() => seedCustomer(IDS.tenantB, 'CUS-SAME-CODE', 'old-b'))
    expect(error?.code).toBe('23505')
    expect(error?.message).toMatch(/Customer_code_key/)
  })

  it('replaces the old index while preserving every seeded Customer and the exact ordered digest', async () => {
    await armOldIndex()
    for (let i = 0; i < 200; i += 1) {
      await seedCustomer([IDS.tenantA, IDS.tenantB, IDS.tenantC][i % 3], `CUS-SEEDED-${i}`, `bulk-${i}`)
    }
    const before = (await client.query(`SELECT count(*)::int AS count, md5(string_agg(id || code || "tenantId", ',' ORDER BY id)) AS digest FROM "Customer"`)).rows[0]
    await client.query(MIGRATION)
    const after = (await client.query(`SELECT count(*)::int AS count, md5(string_agg(id || code || "tenantId", ',' ORDER BY id)) AS digest FROM "Customer"`)).rows[0]
    expect(after).toEqual(before)
    expect(after.count).toBe(200)
    await expectOnlyNewIndex()
  })

  it('enforces tenant-plus-code uniqueness and permits the same code in another tenant', async () => {
    await armOldIndex()
    await client.query(MIGRATION)
    await seedCustomer(IDS.tenantA, 'CUS-REUSED', 'new-a')
    const error = await errorDetails(() => seedCustomer(IDS.tenantA, 'CUS-REUSED', 'new-a-duplicate'))
    expect(error?.code).toBe('23505')
    expect(error?.message).toMatch(/Customer_tenantId_code_key/)
    await expect(seedCustomer(IDS.tenantB, 'CUS-REUSED', 'new-b')).resolves.toMatchObject({ code: 'CUS-REUSED', tenantId: IDS.tenantB })
  })

  it('observes the deploy-to-apply service behavior under old and new indexes', async () => {
    await armOldIndex()
    const first = await ingest(IDS.tenantA, 'line-old-tenant-a', 'thread-old-tenant-a')
    const firstCustomer = await prisma.customer.findUnique({ where: { id: first.customerId } })
    const secondError = await errorDetails(() => ingest(IDS.tenantB, 'line-old-tenant-b', 'thread-old-tenant-b'))
    expect(firstCustomer.code).toMatch(/^CUS-SHARED-CUSTOMER/) // generator truncates the name part
    expect(secondError?.code).toBe('P2002')
    expect(secondError?.metaTarget).toEqual(['code'])
    expect(await customerCount(IDS.tenantB)).toBe(0)
    expect(await prisma.customer.findUnique({ where: { id: first.customerId } })).toMatchObject({ id: first.customerId, code: firstCustomer.code })
    // ingestLineMessage retries the full transaction at most twice after the first P2002; this
    // assertion verifies the exhausted result, while PostgreSQL leaves no failed-attempt rows.

    await client.query(MIGRATION)
    const second = await ingest(IDS.tenantB, 'line-old-tenant-b', 'thread-new-tenant-b')
    expect((await prisma.customer.findUnique({ where: { id: second.customerId } })).code).toBe(firstCustomer.code)
    expect(await customerCount(IDS.tenantB)).toBe(1)

    await armNewIndex()
    const newFirst = await ingest(IDS.tenantA, 'line-new-tenant-a', 'thread-new-tenant-a')
    const newSecond = await ingest(IDS.tenantB, 'line-new-tenant-b', 'thread-new-tenant-b')
    expect((await prisma.customer.findUnique({ where: { id: newFirst.customerId } })).code)
      .toBe((await prisma.customer.findUnique({ where: { id: newSecond.customerId } })).code)
  })

  it('rolls back index replacement when duplicate codes prevent restoration of the old global index', async () => {
    await armOldIndex()
    await client.query(MIGRATION)
    await seedCustomer(IDS.tenantA, 'CUS-ROLLBACK', 'rollback-a')
    await client.query('BEGIN')
    await client.query('DROP INDEX "Customer_tenantId_code_key"')
    await client.query('CREATE UNIQUE INDEX "Customer_code_key" ON "Customer"("code")')
    await client.query('COMMIT')
    await expectOnlyOldIndex()

    await armOldIndex()
    await client.query(MIGRATION)
    await seedCustomer(IDS.tenantA, 'CUS-ROLLBACK-DUPLICATE', 'rollback-dup-a')
    await seedCustomer(IDS.tenantB, 'CUS-ROLLBACK-DUPLICATE', 'rollback-dup-b')
    await client.query('BEGIN')
    await client.query('DROP INDEX "Customer_tenantId_code_key"')
    const failure = await errorDetails(() => client.query('CREATE UNIQUE INDEX "Customer_code_key" ON "Customer"("code")'))
    expect(failure?.code).toBe('23505')
    await client.query('ROLLBACK')
    await expectOnlyNewIndex()
  })
})
