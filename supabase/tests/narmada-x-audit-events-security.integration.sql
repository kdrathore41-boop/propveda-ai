-- Disposable PostgreSQL regression test for the Narmada X durable audit table.
-- Run only in the ephemeral GitHub Actions database; never against production/shared DB.
-- Verifies the migration's intended contract: API roles get no access, service_role
-- gets INSERT only, RLS is enabled, and UPDATE/DELETE are rejected by the append-only trigger.

begin;

do $$
declare
  v_table regclass := 'public.narmada_x_audit_events'::regclass;
  v_role text;
  v_privilege text;
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid=v_table) then
    raise exception 'SECURITY FAILURE: RLS is not enabled on narmada_x_audit_events';
  end if;

  foreach v_role in array array['anon','authenticated'] loop
    foreach v_privilege in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
      if has_table_privilege(v_role,v_table,v_privilege) then
        raise exception 'SECURITY FAILURE: % unexpectedly has % on narmada_x_audit_events',v_role,v_privilege;
      end if;
    end loop;
  end loop;

  if not has_table_privilege('service_role',v_table,'INSERT') then
    raise exception 'SECURITY FAILURE: service_role is missing INSERT on narmada_x_audit_events';
  end if;

  foreach v_privilege in array array['SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege('service_role',v_table,v_privilege) then
      raise exception 'SECURITY FAILURE: service_role unexpectedly has % on narmada_x_audit_events',v_privilege;
    end if;
  end loop;

  raise notice 'PASS: audit table RLS and least-privilege ACL matrix';
end;
$$;

-- Exercise the actual service_role insert path. No RETURNING clause is used because
-- the application role intentionally has no SELECT privilege.
set local role service_role;
insert into public.narmada_x_audit_events(event_id,action,entity_id,details,created_at)
values(
  '123e4567-e89b-42d3-a456-426614174601',
  'NX_CI_AUDIT_INSERT',
  'nx-audit-ci-entity',
  '{"source":"disposable-postgres-ci"}'::jsonb,
  clock_timestamp()
);
reset role;

do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.narmada_x_audit_events
  where event_id='123e4567-e89b-42d3-a456-426614174601';

  if v_count<>1 then
    raise exception 'SECURITY FAILURE: service_role INSERT did not persist exactly one audit event';
  end if;
  raise notice 'PASS: service_role can append an audit event';
end;
$$;

-- Check that service_role cannot read its own appended event despite BYPASSRLS.
set local role service_role;
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform 1 from public.narmada_x_audit_events
    where event_id='123e4567-e89b-42d3-a456-426614174601';
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'SECURITY FAILURE: service_role read the audit table';
  end if;
  raise notice 'PASS: service_role cannot SELECT audit events';
end;
$$;
reset role;

-- The table owner can attempt mutation, but the trigger must reject UPDATE and DELETE.
do $$
declare
  v_rejected boolean;
  v_message text;
begin
  v_rejected := false;
  begin
    update public.narmada_x_audit_events
    set action='NX_CI_TAMPERED'
    where event_id='123e4567-e89b-42d3-a456-426614174601';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message<>'Narmada X audit events are append-only' then
      raise exception 'Unexpected UPDATE rejection: %',v_message;
    end if;
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'SECURITY FAILURE: audit UPDATE was not rejected by append-only trigger';
  end if;

  v_rejected := false;
  begin
    delete from public.narmada_x_audit_events
    where event_id='123e4567-e89b-42d3-a456-426614174601';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message<>'Narmada X audit events are append-only' then
      raise exception 'Unexpected DELETE rejection: %',v_message;
    end if;
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'SECURITY FAILURE: audit DELETE was not rejected by append-only trigger';
  end if;

  if not exists (
    select 1 from public.narmada_x_audit_events
    where event_id='123e4567-e89b-42d3-a456-426614174601'
      and action='NX_CI_AUDIT_INSERT'
  ) then
    raise exception 'SECURITY FAILURE: rejected mutation changed the audit event';
  end if;

  raise notice 'PASS: append-only trigger rejects UPDATE and DELETE without altering the event';
end;
$$;

rollback;
