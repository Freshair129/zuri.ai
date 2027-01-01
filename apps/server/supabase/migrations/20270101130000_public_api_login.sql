-- @req FR-318 — the database login of the public API surface: it can read five
-- columns of the Businesses of the Tenant set for the transaction, nothing else.
-- @spec ADR-133, ADR-018, docs/plans/ESI-03-PUBLIC-API-DATABASE-ISOLATION-DESIGN-20270101.md
-- @tested tests/postgres/public-api-isolation.test.js
--
-- No password is set here. The operator sets it outside Git and chat; until
-- then the role cannot authenticate. Runs with or without the web roles.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
select pg_advisory_xact_lock(hashtext('zuri:public-api:login:v1'));

do $login_role$
begin
  if not exists (select 1 from pg_roles where rolname = 'zuri_public_api_login') then
    create role zuri_public_api_login login noinherit nobypassrls
      nosuperuser nocreatedb nocreaterole noreplication;
  end if;
end
$login_role$;

-- Set on every apply, so a pre-existing role is brought to the same limits. The
-- two settings are safety nets only: a session can change them.
alter role zuri_public_api_login connection limit 10;
alter role zuri_public_api_login set default_transaction_read_only = on;
alter role zuri_public_api_login set statement_timeout = '5s';

do $grants$
begin
  execute format('grant connect on database %I to zuri_public_api_login', current_database());
end
$grants$;

grant usage on schema public to zuri_public_api_login;
grant select (id, "tenantId", code, name, status) on table public."Business" to zuri_public_api_login;

alter table public."Business" enable row level security;

-- Permissive policies add up, so the restrictive twin keeps any other policy
-- without a role list from widening this role.
drop policy if exists zuri_public_api_read on public."Business";
create policy zuri_public_api_read on public."Business"
  for select to zuri_public_api_login
  using (
    status = 'ACTIVE'
    and "tenantId" = nullif(current_setting('zuri.api_tenant_id', true), '')
    and id = any (string_to_array(nullif(current_setting('zuri.api_business_ids', true), ''), ','))
  );

drop policy if exists zuri_public_api_bound on public."Business";
create policy zuri_public_api_bound on public."Business"
  as restrictive for select to zuri_public_api_login
  using (
    status = 'ACTIVE'
    and "tenantId" = nullif(current_setting('zuri.api_tenant_id', true), '')
    and id = any (string_to_array(nullif(current_setting('zuri.api_business_ids', true), ''), ','))
  );

-- The role may already exist (it is cluster-wide). Whatever the route here, it
-- ends with exactly these rights or the whole migration rolls back.
do $postcondition$
declare
  role_oid oid := (select oid from pg_roles where rolname = 'zuri_public_api_login');
begin
  if exists (select 1 from pg_roles where oid = role_oid
      and (rolsuper or rolbypassrls or not rolcanlogin or rolinherit or rolcreaterole
        or rolcreatedb or rolreplication))
    or exists (select 1 from pg_auth_members where member = role_oid)
    -- Nobody may use this role's rights. PostgreSQL 16+ gives the creator an
    -- admin-only membership; that one neither inherits nor can SET ROLE.
    or exists (select 1 from pg_auth_members m where m.roleid = role_oid
      and not (m.admin_option
        and not coalesce((to_jsonb(m)->>'inherit_option')::boolean, true)
        and not coalesce((to_jsonb(m)->>'set_option')::boolean, true)))
    or exists (select 1 from pg_database d, aclexplode(d.datacl) a
      where d.datname = current_database() and a.grantee = role_oid
        and (a.privilege_type <> 'CONNECT' or a.is_grantable))
    or exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a where a.grantee = role_oid)
    or has_schema_privilege(role_oid, 'public', 'CREATE')
    or exists (select 1 from pg_shdepend where refclassid = 'pg_authid'::regclass
      and refobjid = role_oid and deptype = 'o')
    or exists (select 1 from pg_class c, aclexplode(c.relacl) a where a.grantee = role_oid)
    or exists (select 1 from pg_attribute t, aclexplode(t.attacl) a
      where a.grantee = role_oid
        and (t.attrelid <> 'public."Business"'::regclass
          or t.attname not in ('id', 'tenantId', 'code', 'name', 'status')
          or a.privilege_type <> 'SELECT' or a.is_grantable))
    or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where a.grantee = role_oid)
    or exists (select 1 from pg_namespace n, aclexplode(n.nspacl) a
      where a.grantee = role_oid
        and (n.nspname <> 'public' or a.privilege_type <> 'USAGE' or a.is_grantable))
  then
    raise exception 'PUBLIC_API_LOGIN_MISMATCH: zuri_public_api_login has attributes or rights beyond the public read';
  end if;

  -- A GRANT without grant option only warns, so also require what was granted.
  if not has_database_privilege(role_oid, current_database(), 'CONNECT')
    or not has_schema_privilege(role_oid, 'public', 'USAGE')
    or exists (select 1 from unnest(array['id', 'tenantId', 'code', 'name', 'status']) as needed(col)
      where not has_column_privilege(role_oid, 'public."Business"', needed.col, 'SELECT'))
  then
    raise exception 'PUBLIC_API_LOGIN_INCOMPLETE: zuri_public_api_login did not receive the public read';
  end if;
end
$postcondition$;

comment on role zuri_public_api_login is
  'Zuri public API login (FR-318); no password in migration; member of no role.';

commit;
