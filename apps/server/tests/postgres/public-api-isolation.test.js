// @req FR-318 — the database itself limits what the public surface login can read.
// @spec ADR-133, ADR-057 (no production database is ever a test target)
// @tested self
//
// Own disposable cluster: roles are cluster-wide and this suite enables row
// security, neither of which may leak into the shared PostgreSQL suites.
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@zuri/prisma-postgres'
import { startEmbeddedPostgres } from '../helpers/embedded-postgres'
import { listBoundBusinesses } from '@/modules/business/application/business-public-read'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ROLE = 'zuri_public_api_login'
const MIGRATION = path.join(ROOT, 'supabase/migrations/20270101130000_public_api_login.sql')
const PUBLISHED = { id: true, code: true, name: true }

let server, second, ddl, admin, web, api, apiPool, A, B
const password = randomBytes(24).toString('hex')
const webPassword = randomBytes(24).toString('hex')
const pgClients = []
const prismaClients = []

const migration = () => readFileSync(MIGRATION, 'utf8')

function urlFor(database, user, secret, params = {}, cluster = server) {
  const url = new URL(cluster.url)
  url.pathname = `/${database}`
  if (user) { url.username = user; url.password = secret }
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return url.href
}

async function connect(url) {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  pgClients.push(client)
  return client
}

function prismaFor(url) {
  const db = new PrismaClient({ datasources: { db: { url } } })
  prismaClients.push(db)
  return db
}

// A database with the current application schema, reached as the superuser.
async function createDatabase(name) {
  const root = await connect(server.url)
  await root.query(`CREATE DATABASE ${name}`)
  const client = await connect(urlFor(name))
  await client.query(ddl)
  return client
}

async function seedTenant(db, extra = {}) {
  const identity = () => ({ code: randomUUID(), name: 'Synthetic' })
  const portfolio = await db.portfolio.create({ data: identity() })
  const tenant = await db.tenant.create({ data: { ...identity(), portfolioId: portfolio.id } })
  const business = (data = {}) => db.business.create({ data: { ...identity(), tenantId: tenant.id, ...data } })
  const bound = [await business(), await business()]
  const archived = await business({ status: 'ARCHIVED' })
  const unbound = await business()
  return { tenantId: tenant.id, bound: bound.map((row) => row.id).sort(), archived: archived.id, unbound: unbound.id, ...extra }
}

const grant = (tenant, businessIds = [...tenant.bound, tenant.archived]) => ({ tenantId: tenant.tenantId, businessIds })

function scoped(db, { tenantId, businessIds }, run) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('zuri.api_tenant_id', ${tenantId}, true), set_config('zuri.api_business_ids', ${businessIds.join(',')}, true)`
    return run(tx)
  })
}

const readIds = async (db, scope) =>
  (await scoped(db, scope, (tx) => tx.business.findMany({ select: PUBLISHED }))).map((row) => row.id).sort()

beforeAll(async () => {
  server = await startEmbeddedPostgres({ label: 'public-api', database: 'public_api_test' })
  ddl = execFileSync(process.execPath, [path.join(ROOT, 'node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.postgres.prisma', '--script'],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  admin = await createDatabase('supabase_shape')
  // The web roles and their permissive policy, as the role cutover leaves them.
  await admin.query(`CREATE ROLE zuri_app_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
    CREATE ROLE zuri_web_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '${webPassword}';
    GRANT zuri_app_runtime TO zuri_web_login;
    GRANT USAGE ON SCHEMA public TO zuri_app_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zuri_app_runtime;
    ALTER TABLE "Business" ENABLE ROW LEVEL SECURITY;
    CREATE POLICY zuri_app_runtime_all ON "Business" FOR ALL TO zuri_app_runtime, zuri_web_login USING (true) WITH CHECK (true)`)
  const owner = prismaFor(urlFor('supabase_shape'))
  A = await seedTenant(owner)
  B = await seedTenant(owner)
  await admin.query(migration())
  await admin.query(`ALTER ROLE ${ROLE} PASSWORD '${password}'`)
  api = prismaFor(urlFor('supabase_shape', ROLE, password, { connection_limit: '1' }))
  apiPool = prismaFor(urlFor('supabase_shape', ROLE, password, { connection_limit: '4' }))
  web = prismaFor(urlFor('supabase_shape', 'zuri_web_login', webPassword))
}, 180000)

afterAll(async () => {
  try {
    await Promise.all(prismaClients.map((db) => db.$disconnect()))
    await Promise.all(pgClients.map((client) => client.end()))
  } finally {
    try { await second?.stop() } finally { await server?.stop() }
  }
})

describe('public API login: rows', () => {
  it('returns only the bound, active Businesses of the scoped Tenant, even with no where', async () => {
    expect(await readIds(api, grant(A))).toEqual(A.bound)
    expect(await readIds(api, grant(B))).toEqual(B.bound)
  })

  it('returns nothing when no scope is set', async () => {
    expect(await api.business.findMany({ select: PUBLISHED })).toEqual([])
  })

  it('returns nothing for another Tenant\'s Business id', async () => {
    expect(await readIds(api, { tenantId: A.tenantId, businessIds: B.bound })).toEqual([])
  })

  it('serves the route query with cursor and page size', async () => {
    const page = (after) => scoped(api, grant(A), (tx) =>
      listBoundBusinesses({ ...grant(A), after, take: 1, db: tx }))
    const first = await page(undefined)
    const second = await page(first[0].id)
    expect([first[0].id, second[0].id]).toEqual(A.bound)
    expect(Object.keys(first[0]).sort()).toEqual(['code', 'id', 'name'])
  })

  it('is not widened by a permissive policy without a role list', async () => {
    await admin.query('CREATE POLICY out_of_band ON "Business" FOR ALL USING (true)')
    try {
      expect(await readIds(api, grant(A))).toEqual(A.bound)
      expect(await api.business.findMany({ select: PUBLISHED })).toEqual([])
      expect(await readIds(api, { tenantId: A.tenantId, businessIds: B.bound })).toEqual([])
    } finally {
      await admin.query('DROP POLICY out_of_band ON "Business"')
    }
  })

  it('does not carry a scope past commit or rollback', async () => {
    await readIds(api, grant(A))
    expect(await api.business.findMany({ select: PUBLISHED })).toEqual([])
    await expect(scoped(api, grant(A), () => { throw new Error('ROLLBACK') })).rejects.toThrow('ROLLBACK')
    expect(await api.business.findMany({ select: PUBLISHED })).toEqual([])
  })

  it('keeps concurrent Tenants apart on one connection and on several', async () => {
    for (const db of [api, apiPool]) {
      const results = await Promise.all([A, B, A, B, A, B].map((tenant) => readIds(db, grant(tenant))))
      expect(results).toEqual([A, B, A, B, A, B].map((tenant) => tenant.bound))
    }
  })
})

describe('public API login: privileges', () => {
  it('refuses a read without select and a relation include', async () => {
    await expect(scoped(api, grant(A), (tx) => tx.business.findMany())).rejects.toThrow(/permission denied/)
    await expect(scoped(api, grant(A), (tx) => tx.business.findMany({ include: { workspaces: true } }))).rejects.toThrow(/permission denied/)
  })

  it('refuses other tables, other columns and every write, with read-only switched off', async () => {
    const client = await connect(urlFor('supabase_shape', ROLE, password))
    await client.query('SET default_transaction_read_only = off')
    for (const statement of [
      'SELECT 1 FROM "Tenant"',
      'SELECT 1 FROM "ApiAccessKey"',
      'SELECT "createdAt" FROM "Business"',
      'UPDATE "Business" SET name = name',
      'INSERT INTO "Business" (id) VALUES (\'x\')',
      'DELETE FROM "Business"',
      'CREATE TABLE public.escape (id int)',
    ]) {
      await expect(client.query(statement), statement).rejects.toMatchObject({ code: '42501' })
    }
  })

  it('can read no table besides Business and belongs to no role', async () => {
    const { rows } = await admin.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\\_%'
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_schema_privilege($1, n.oid, 'USAGE')
        AND (has_any_column_privilege($1, c.oid, 'SELECT, INSERT, UPDATE') OR has_table_privilege($1, c.oid, 'DELETE, TRUNCATE'))`, [ROLE])
    expect(rows).toEqual([{ relname: 'Business' }])
    const roles = await admin.query('SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid = a.member WHERE r.rolname = $1', [ROLE])
    expect(roles.rows).toEqual([])
  })

  it('leaves the web login reading and writing Business as before', async () => {
    const before = await web.business.findMany({ where: { tenantId: A.tenantId } })
    expect(before).toHaveLength(4)
    const row = await web.business.update({ where: { id: A.unbound }, data: { name: 'Renamed' } })
    expect(row.name).toBe('Renamed')
  })
})

describe('public API login: the migration', () => {
  it('applies a second time without change', async () => {
    await admin.query(migration())
    expect(await readIds(api, grant(A))).toEqual(A.bound)
  })

  it.each([
    ['an extra table grant', `GRANT SELECT ON "Tenant" TO ${ROLE}`, `REVOKE SELECT ON "Tenant" FROM ${ROLE}`],
    ['an extra column grant', `GRANT SELECT ("createdAt") ON "Business" TO ${ROLE}`, `REVOKE SELECT ("createdAt") ON "Business" FROM ${ROLE}`],
    ['a role membership', `GRANT zuri_app_runtime TO ${ROLE}`, `REVOKE zuri_app_runtime FROM ${ROLE}`],
    ['row security bypass', `ALTER ROLE ${ROLE} BYPASSRLS`, `ALTER ROLE ${ROLE} NOBYPASSRLS`],
    ['a member', `GRANT ${ROLE} TO zuri_web_login`, `REVOKE ${ROLE} FROM zuri_web_login`],
    ['a database grant', `GRANT TEMPORARY ON DATABASE supabase_shape TO ${ROLE}`, `REVOKE TEMPORARY ON DATABASE supabase_shape FROM ${ROLE}`],
    ['a schema grant', `GRANT CREATE ON SCHEMA public TO ${ROLE}`, `REVOKE CREATE ON SCHEMA public FROM ${ROLE}`],
    ['a grantable column', `GRANT SELECT (id) ON "Business" TO ${ROLE} WITH GRANT OPTION`, `REVOKE GRANT OPTION FOR SELECT (id) ON "Business" FROM ${ROLE}`],
    ['a default privilege', `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${ROLE}`, `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM ${ROLE}`],
    ['a function grant', `CREATE FUNCTION public.probe() RETURNS int LANGUAGE sql AS 'SELECT 1'; GRANT EXECUTE ON FUNCTION public.probe() TO ${ROLE}`, 'DROP FUNCTION public.probe()'],
    ['an owned object', `CREATE TABLE public.owned (id int); ALTER TABLE public.owned OWNER TO ${ROLE}`, 'DROP TABLE public.owned'],
  ])('refuses an existing role that has %s', async (_, arrange, undo) => {
    await admin.query(arrange)
    try {
      await expect(admin.query(migration())).rejects.toThrow('PUBLIC_API_LOGIN_MISMATCH')
    } finally {
      await admin.query('ROLLBACK')
      await admin.query(undo)
    }
  })

  it('sets the connection limit and the safety-net settings', async () => {
    await admin.query(`ALTER ROLE ${ROLE} CONNECTION LIMIT -1`)
    await admin.query(migration())
    const { rows } = await admin.query('SELECT rolconnlimit, rolconfig FROM pg_roles WHERE rolname = $1', [ROLE])
    expect(rows[0].rolconnlimit).toBe(10)
    expect([...rows[0].rolconfig].sort()).toEqual(['default_transaction_read_only=on', 'statement_timeout=5s'])
  })

  it('applies twice by a CREATEROLE owner that is not a superuser, as on Supabase', async () => {
    second = await startEmbeddedPostgres({ label: 'public-api-owner', database: 'public_api_owner' })
    const root = await connect(second.url)
    const secret = randomBytes(24).toString('hex')
    await root.query(`CREATE ROLE applier LOGIN NOSUPERUSER CREATEROLE PASSWORD '${secret}'`)
    await root.query(ddl)
    await root.query('ALTER DATABASE public_api_owner OWNER TO applier; ALTER SCHEMA public OWNER TO applier; ALTER TABLE "Business" OWNER TO applier')
    const tenant = await seedTenant(prismaFor(second.url))
    const applier = await connect(urlFor('public_api_owner', 'applier', secret, {}, second))
    await applier.query(migration())
    await applier.query(migration())
    await applier.query(`ALTER ROLE ${ROLE} PASSWORD '${password}'`)
    const db = prismaFor(urlFor('public_api_owner', ROLE, password, {}, second))
    expect(await readIds(db, grant(tenant))).toEqual(tenant.bound)
  })

  it('works on a self-hosted shape: a Business owner that is not a superuser and no web policy', async () => {
    const plain = await createDatabase('self_hosted_shape')
    await plain.query('CREATE ROLE plain_owner NOLOGIN NOSUPERUSER; GRANT USAGE ON SCHEMA public TO plain_owner; ALTER TABLE "Business" OWNER TO plain_owner')
    const owner = prismaFor(urlFor('self_hosted_shape'))
    const tenant = await seedTenant(owner)
    await plain.query(migration())
    await plain.query('SET ROLE plain_owner')
    const seen = await plain.query('SELECT count(*)::int AS n FROM "Business"')
    await plain.query('RESET ROLE')
    expect(seen.rows[0].n).toBe(4)
    const db = prismaFor(urlFor('self_hosted_shape', ROLE, password))
    expect(await readIds(db, grant(tenant))).toEqual(tenant.bound)
  })

  it('works where CONNECT and schema usage are revoked from PUBLIC', async () => {
    const closed = await createDatabase('closed_shape')
    await closed.query('REVOKE ALL ON DATABASE closed_shape FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC')
    const owner = prismaFor(urlFor('closed_shape'))
    const tenant = await seedTenant(owner)
    await closed.query(migration())
    const db = prismaFor(urlFor('closed_shape', ROLE, password))
    expect(await readIds(db, grant(tenant))).toEqual(tenant.bound)
  })
})
