-- Disposable PostgreSQL 16 regression tests for event-trigger and ACL semantics.
-- This is a synthetic harness: it does NOT import or modify the live Supabase
-- public.rls_auto_enable() function. It validates PostgreSQL behaviour and the
-- fail-closed contract expected of a hardened implementation.
-- Run only in the ephemeral GitHub Actions database; never against production.

begin;

grant usage on schema public to anon, authenticated;

-- A minimal event-trigger helper with a pinned search_path and identifier-safe DDL.
create or replace function public.nx_test_rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
  tbl name;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name = 'public' then
      select c.relname into tbl
      from pg_catalog.pg_class c
      where c.oid = cmd.objid;

      execute format(
        'alter table if exists %I.%I enable row level security',
        cmd.schema_name,
        tbl
      );
    end if;
  end loop;
end;
$$;

-- The default PUBLIC EXECUTE grant is intentional here to reproduce the
-- Advisor's callable-function permission condition in an isolated database.
create event trigger nx_test_ensure_rls
on ddl_command_end
when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
execute function public.nx_test_rls_auto_enable();

create table public.nx_rls_acl_probe (id bigint primary key);
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.nx_rls_acl_probe'::regclass) then
    raise exception 'FAIL: event trigger did not enable RLS on a new public table';
  end if;
  raise notice 'PASS: event trigger enables RLS on a new public table';
end;
$$;

-- A SECURITY DEFINER event-trigger function can have EXECUTE permission
-- while PostgreSQL still rejects direct invocation outside DDL event context.
do $$
declare
  v_sqlstate text;
begin
  if not has_function_privilege('anon',
       'public.nx_test_rls_auto_enable()'::regprocedure, 'EXECUTE')
     or not has_function_privilege('authenticated',
       'public.nx_test_rls_auto_enable()'::regprocedure, 'EXECUTE') then
    raise exception 'Fixture error: expected PUBLIC EXECUTE inheritance was absent';
  end if;
end;
$$;

set local role anon;
do $$
declare
  v_rejected boolean := false;
begin
  begin
    execute 'select public.nx_test_rls_auto_enable()';
  exception
    when feature_not_supported then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'FAIL: anon directly invoked an event-trigger function';
  end if;
  raise notice 'PASS: anon direct invocation rejected by PostgreSQL event-trigger context';
end;
$$;
reset role;

set local role authenticated;
do $$
declare
  v_rejected boolean := false;
begin
  begin
    execute 'select public.nx_test_rls_auto_enable()';
  exception
    when feature_not_supported then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'FAIL: authenticated directly invoked an event-trigger function';
  end if;
  raise notice 'PASS: authenticated direct invocation rejected by PostgreSQL event-trigger context';
end;
$$;
reset role;

-- TRUNCATE is not blocked by row-level security. Table privilege is a separate gate.
insert into public.nx_rls_acl_probe values (1);
grant truncate on public.nx_rls_acl_probe to anon;
set local role anon;
truncate table public.nx_rls_acl_probe;
reset role;

do $$
begin
  if (select count(*) from public.nx_rls_acl_probe) <> 0 then
    raise exception 'FAIL: granted TRUNCATE did not take effect as expected';
  end if;
  raise notice 'PASS: explicit TRUNCATE grant permits truncate despite RLS';
end;
$$;

insert into public.nx_rls_acl_probe values (2);
revoke truncate on public.nx_rls_acl_probe from anon;
set local role anon;
do $$
declare
  v_rejected boolean := false;
begin
  begin
    execute 'truncate table public.nx_rls_acl_probe';
  exception
    when insufficient_privilege then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'FAIL: anon truncated table after TRUNCATE privilege was revoked';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.nx_rls_acl_probe) <> 1 then
    raise exception 'FAIL: denied TRUNCATE unexpectedly changed table rows';
  end if;
  raise notice 'PASS: revoking TRUNCATE blocks anon and preserves rows';
end;
$$;

-- Simulate broad Supabase-style defaults, then revoke them for subsequent objects.
alter default privileges for role postgres in schema public
  grant select, insert, update, delete, truncate, references, trigger
  on tables to anon, authenticated;

create table public.nx_acl_defaults_before_revoke (id bigint primary key);
do $$
begin
  if not has_table_privilege('anon','public.nx_acl_defaults_before_revoke','TRUNCATE')
     or not has_table_privilege('authenticated','public.nx_acl_defaults_before_revoke','INSERT') then
    raise exception 'FAIL: simulated default grants were not inherited by new table';
  end if;
  raise notice 'PASS: simulated broad default ACL applies to newly created table';
end;
$$;

alter default privileges for role postgres in schema public
  revoke all privileges on tables from anon, authenticated;

create table public.nx_acl_defaults_after_revoke (id bigint primary key);
do $$
begin
  if has_table_privilege('anon','public.nx_acl_defaults_after_revoke','SELECT')
     or has_table_privilege('anon','public.nx_acl_defaults_after_revoke','TRUNCATE')
     or has_table_privilege('authenticated','public.nx_acl_defaults_after_revoke','INSERT')
     or has_table_privilege('authenticated','public.nx_acl_defaults_after_revoke','TRUNCATE') then
    raise exception 'FAIL: revoked default ACL still grants API-role table privileges';
  end if;
  raise notice 'PASS: default ACL revoke affects newly created tables';
end;
$$;

-- Explicitly test the fail-closed DDL contract with an injected failure.
-- This second synthetic trigger models a hardened handler that propagates errors.
create or replace function public.nx_test_rls_fail_closed()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if current_setting('nx.test_force_rls_failure', true) = 'on' then
    raise insufficient_privilege using message = 'injected RLS enablement failure';
  end if;
end;
$$;

create event trigger nx_test_fail_closed
on ddl_command_end
when tag in ('CREATE TABLE')
execute function public.nx_test_rls_fail_closed();

set local nx.test_force_rls_failure = 'on';
do $$
declare
  v_aborted boolean := false;
begin
  begin
    execute 'create table public.nx_fail_closed_probe (id bigint)';
  exception
    when insufficient_privilege then
      v_aborted := true;
  end;
  if not v_aborted then
    raise exception 'FAIL: injected RLS failure did not abort CREATE TABLE';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.nx_fail_closed_probe') is not null then
    raise exception 'FAIL: table persisted after injected event-trigger failure';
  end if;
  raise notice 'PASS: propagated event-trigger failure aborts DDL and leaves no table';
end;
$$;

-- Isolate the next failure case from the injected-failure trigger above.
-- Its GUC is transaction-local, so disable it before the independent NULL-lookup test.
drop event trigger nx_test_fail_closed;
set local nx.test_force_rls_failure = 'off';


-- Exercise the null-object lookup failure explicitly. The GUC makes the
-- catalog lookup miss while retaining the real event-trigger command path.
-- A hardened implementation must raise, causing the CREATE TABLE to roll back.
create or replace function public.nx_test_rls_missing_object_fail_closed()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
  tbl name;
  lookup_oid oid;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag = 'CREATE TABLE'
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name = 'public' then
      lookup_oid := cmd.objid;
      if current_setting('nx.test_force_missing_object', true) = 'on' then
        lookup_oid := 0;
      end if;

      select c.relname into tbl
      from pg_catalog.pg_class c
      where c.oid = lookup_oid;

      if tbl is null then
        raise exception 'RLS event trigger could not resolve relation for %', cmd.object_identity;
      end if;

      execute format(
        'alter table if exists %I.%I enable row level security',
        cmd.schema_name,
        tbl
      );
    end if;
  end loop;
end;
$$;

create event trigger nx_test_missing_object
on ddl_command_end
when tag in ('CREATE TABLE')
execute function public.nx_test_rls_missing_object_fail_closed();

set local nx.test_force_missing_object = 'on';
do $$
declare
  v_aborted boolean := false;
begin
  begin
    execute 'create table public.nx_missing_object_probe (id bigint)';
  exception
    when raise_exception then
      v_aborted := true;
  end;
  if not v_aborted then
    raise exception 'FAIL: missing relation lookup did not abort CREATE TABLE';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.nx_missing_object_probe') is not null then
    raise exception 'FAIL: table persisted after missing relation lookup failure';
  end if;
  raise notice 'PASS: NULL relation lookup propagates and aborts DDL';
end;
$$;

rollback;
