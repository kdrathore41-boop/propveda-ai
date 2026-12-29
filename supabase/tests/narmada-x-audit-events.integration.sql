-- Disposable PostgreSQL integration tests for Narmada X audit-event hardening.
-- Run only in the ephemeral PostgreSQL 16 CI database.
\set ON_ERROR_STOP on

begin;

do $assertions$
declare
  v_owner text;
  v_function_owner text;
  v_role record;
  v_bad integer;
begin
  select pg_catalog.pg_get_userbyid(c.relowner)
    into v_owner
  from pg_catalog.pg_class c
  where c.oid='public.narmada_x_audit_events'::regclass;

  select pg_catalog.pg_get_userbyid(p.proowner)
    into v_function_owner
  from pg_catalog.pg_proc p
  where p.oid='public.prevent_narmada_x_audit_mutation()'::regprocedure;

  if v_owner <> 'nx_audit_owner' or v_function_owner <> 'nx_audit_owner' then
    raise exception 'Audit table/function owner mismatch: table=%, function=%',v_owner,v_function_owner;
  end if;

  select * into v_role from pg_catalog.pg_roles where rolname='nx_audit_owner';
  if v_role.rolcanlogin or v_role.rolsuper or v_role.rolcreatedb
     or v_role.rolcreaterole or v_role.rolreplication or v_role.rolbypassrls
     or v_role.rolinherit then
    raise exception 'nx_audit_owner has an unsafe role attribute';
  end if;

  if exists (select 1 from pg_catalog.pg_auth_members
             where roleid=v_role.oid or member=v_role.oid) then
    raise exception 'nx_audit_owner has unexpected role memberships';
  end if;

  if not (select c.relrowsecurity and c.relforcerowsecurity
          from pg_catalog.pg_class c
          where c.oid='public.narmada_x_audit_events'::regclass) then
    raise exception 'Audit table must have RLS enabled and forced';
  end if;

  if not has_table_privilege('service_role','public.narmada_x_audit_events','INSERT')
     or has_table_privilege('service_role','public.narmada_x_audit_events','SELECT')
     or has_table_privilege('service_role','public.narmada_x_audit_events','UPDATE')
     or has_table_privilege('service_role','public.narmada_x_audit_events','DELETE')
     or has_table_privilege('service_role','public.narmada_x_audit_events','TRUNCATE') then
    raise exception 'service_role audit-table privileges are not INSERT-only';
  end if;

  if has_table_privilege('anon','public.narmada_x_audit_events','INSERT')
     or has_table_privilege('anon','public.narmada_x_audit_events','SELECT')
     or has_table_privilege('authenticated','public.narmada_x_audit_events','INSERT')
     or has_table_privilege('authenticated','public.narmada_x_audit_events','SELECT') then
    raise exception 'anon/authenticated unexpectedly have audit-table privileges';
  end if;

  select count(*) into v_bad
  from pg_catalog.pg_trigger t
  where t.tgrelid='public.narmada_x_audit_events'::regclass
    and not t.tgisinternal
    and t.tgenabled='O'
    and t.tgname in ('narmada_x_audit_no_update','narmada_x_audit_no_truncate');

  if v_bad <> 2 then
    raise exception 'Expected enabled append-only row and truncate triggers, found %',v_bad;
  end if;

  if not exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid='public.prevent_narmada_x_audit_mutation()'::regprocedure
      and coalesce(array_to_string(p.proconfig,','),'') like '%search_path=""%'
      and p.prosecdef is false
  ) then
    raise exception 'Audit trigger function must be SECURITY INVOKER with empty search_path';
  end if;

  raise notice 'PASS: audit owner, role attributes, RLS, grants, and trigger catalog assertions';
end;
$assertions$;

set local role service_role;

insert into public.narmada_x_audit_events(event_id,action,entity_id,details,created_at)
values(
  '123e4567-e89b-42d3-a456-426614174701',
  'CI_AUDIT_INSERT',
  'NX-AUDIT-CI-001',
  '{"synthetic":true,"suite":"A01-A05"}'::jsonb,
  pg_catalog.now()
);

do $service_role_read_denied$
begin
  begin
    perform 1 from public.narmada_x_audit_events;
    raise exception 'SECURITY FAILURE: service_role unexpectedly read audit events';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role cannot SELECT audit events';
  end;
end;
$service_role_read_denied$;

reset role;

rollback;
