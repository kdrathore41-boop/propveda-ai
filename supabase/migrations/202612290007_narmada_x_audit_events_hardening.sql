-- Narmada X audit-table hardening.
-- Requires nx_audit_owner to be provisioned by a trusted database operator.
-- This migration must run as a role authorized to transfer object ownership.
-- Never run this migration against a shared/production database as a test.

begin;

do $preflight$
declare
  v_owner oid;
  v_bad boolean;
begin
  select oid into v_owner
  from pg_catalog.pg_roles
  where rolname = 'nx_audit_owner';

  if v_owner is null then
    raise exception 'Required role nx_audit_owner is missing; provision it securely before migration';
  end if;

  select (rolcanlogin or rolsuper or rolcreatedb or rolcreaterole
          or rolreplication or rolbypassrls or rolinherit)
    into v_bad
  from pg_catalog.pg_roles
  where oid = v_owner;

  if v_bad is distinct from false then
    raise exception 'nx_audit_owner must be NOLOGIN, NOINHERIT, non-superuser, non-BYPASSRLS, and have no elevated role attributes';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_auth_members m
    where m.roleid = v_owner
       or m.member = v_owner
  ) then
    raise exception 'nx_audit_owner must have no role memberships or member roles';
  end if;

  if not exists (select 1 from pg_catalog.pg_roles where rolname='anon')
     or not exists (select 1 from pg_catalog.pg_roles where rolname='authenticated')
     or not exists (select 1 from pg_catalog.pg_roles where rolname='service_role') then
    raise exception 'Required Supabase API roles are missing';
  end if;

  if to_regclass('public.narmada_x_audit_events') is null
     or to_regprocedure('public.prevent_narmada_x_audit_mutation()') is null then
    raise exception 'Migration 005 audit table or trigger function is missing';
  end if;

  if exists (
    select 1 from pg_catalog.pg_auth_members m
    where m.roleid = v_owner
      and m.member in (
        (select oid from pg_catalog.pg_roles where rolname='anon'),
        (select oid from pg_catalog.pg_roles where rolname='authenticated'),
        (select oid from pg_catalog.pg_roles where rolname='service_role')
      )
  ) then
    raise exception 'An API role must not be a member of nx_audit_owner';
  end if;
end;
$preflight$;

-- PostgreSQL requires the new owner to have CREATE on the containing schema
-- during ownership transfer. Remove that privilege immediately afterwards.
grant create on schema public to nx_audit_owner;
alter table public.narmada_x_audit_events owner to nx_audit_owner;

create or replace function public.prevent_narmada_x_audit_mutation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  raise exception 'Narmada X audit events are append-only';
end;
$function$;

alter function public.prevent_narmada_x_audit_mutation() owner to nx_audit_owner;

drop trigger if exists narmada_x_audit_no_update on public.narmada_x_audit_events;
create trigger narmada_x_audit_no_update
before update or delete on public.narmada_x_audit_events
for each row execute function public.prevent_narmada_x_audit_mutation();

drop trigger if exists narmada_x_audit_no_truncate on public.narmada_x_audit_events;
create trigger narmada_x_audit_no_truncate
before truncate on public.narmada_x_audit_events
for each statement execute function public.prevent_narmada_x_audit_mutation();

alter table public.narmada_x_audit_events enable row level security;
alter table public.narmada_x_audit_events force row level security;

revoke all on table public.narmada_x_audit_events from public, anon, authenticated, service_role;
grant insert on table public.narmada_x_audit_events to service_role;

revoke all on function public.prevent_narmada_x_audit_mutation() from public, anon, authenticated, service_role;
revoke create on schema public from nx_audit_owner;

commit;
