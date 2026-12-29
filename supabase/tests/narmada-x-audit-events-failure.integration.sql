-- Negative/failure-injection tests for Narmada X audit events.
-- Disposable PostgreSQL 16 only. The mutation-test role exists only in CI.
\set ON_ERROR_STOP on

begin;

insert into public.narmada_x_audit_events(event_id,action,entity_id,details,created_at)
values(
  '123e4567-e89b-42d3-a456-426614174702',
  'CI_AUDIT_NEGATIVE',
  'NX-AUDIT-CI-NEG-001',
  '{"synthetic":true}'::jsonb,
  pg_catalog.now()
);

set local role service_role;

do $api_negative$
begin
  begin
    insert into public.narmada_x_audit_events(event_id,action,entity_id,created_at)
    values('123e4567-e89b-42d3-a456-426614174702','DUPLICATE','NX-DUP',pg_catalog.now());
    raise exception 'SECURITY FAILURE: duplicate event_id was accepted';
  exception when unique_violation then
    raise notice 'PASS: duplicate event_id rejected';
  end;

  begin
    insert into public.narmada_x_audit_events(event_id,action,entity_id,created_at)
    values('123e4567-e89b-42d3-a456-426614174703','','NX-BAD-ACTION',pg_catalog.now());
    raise exception 'SECURITY FAILURE: empty action was accepted';
  exception when check_violation then
    raise notice 'PASS: empty action rejected';
  end;

  begin
    insert into public.narmada_x_audit_events(event_id,action,entity_id,created_at)
    values('123e4567-e89b-42d3-a456-426614174704','BAD_ENTITY','',pg_catalog.now());
    raise exception 'SECURITY FAILURE: empty entity_id was accepted';
  exception when check_violation then
    raise notice 'PASS: empty entity_id rejected';
  end;

  begin
    update public.narmada_x_audit_events
       set action='MUTATED'
     where event_id='123e4567-e89b-42d3-a456-426614174702';
    raise exception 'SECURITY FAILURE: service_role UPDATE unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role UPDATE privilege denied';
  end;

  begin
    delete from public.narmada_x_audit_events
     where event_id='123e4567-e89b-42d3-a456-426614174702';
    raise exception 'SECURITY FAILURE: service_role DELETE unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role DELETE privilege denied';
  end;

  begin
    execute 'truncate table public.narmada_x_audit_events';
    raise exception 'SECURITY FAILURE: service_role TRUNCATE unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role TRUNCATE privilege denied';
  end;
end;
$api_negative$;

reset role;

-- Grant mutation rights only to a disposable, non-login CI role so the triggers
-- themselves (not merely the API grants) are exercised.
grant select, update, delete, truncate on public.narmada_x_audit_events to nx_audit_mutation_test;

set local role nx_audit_mutation_test;

do $trigger_negative$
begin
  begin
    update public.narmada_x_audit_events
       set action='MUTATED'
     where event_id='123e4567-e89b-42d3-a456-426614174702';
    raise exception 'TEST FAILURE: UPDATE trigger did not reject mutation';
  exception when others then
    if sqlerrm not like '%Narmada X audit events are append-only%' then
      raise;
    end if;
    raise notice 'PASS: UPDATE trigger rejects mutation';
  end;

  begin
    delete from public.narmada_x_audit_events
     where event_id='123e4567-e89b-42d3-a456-426614174702';
    raise exception 'TEST FAILURE: DELETE trigger did not reject mutation';
  exception when others then
    if sqlerrm not like '%Narmada X audit events are append-only%' then
      raise;
    end if;
    raise notice 'PASS: DELETE trigger rejects mutation';
  end;

  begin
    execute 'truncate table public.narmada_x_audit_events';
    raise exception 'TEST FAILURE: TRUNCATE trigger did not reject mutation';
  exception when others then
    if sqlerrm not like '%Narmada X audit events are append-only%' then
      raise;
    end if;
    raise notice 'PASS: TRUNCATE trigger rejects mutation';
  end;
end;
$trigger_negative$;

reset role;
rollback;
