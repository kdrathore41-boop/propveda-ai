-- STAGING-ONLY HMAC negative tests for the reviewer-key revoke RPC.
-- Run as the Supabase SQL operator on a disposable staging project AFTER migration 006
-- and after exactly one ACTIVE proof key + matching Vault secret have been provisioned.
-- All RPC attempts must fail inside exception subtransactions. The outer transaction
-- is rolled back, including the replay fixture. No reviewer key/event should be changed.
-- This script reads the active HMAC secret only to construct test MACs; it never selects
-- or prints the secret. Do not run against production.

begin;

do $$
declare v_active_count integer;
begin
  select count(*) into v_active_count
  from private.narmada_x_rpc_proof_keys
  where status='ACTIVE' and valid_from<=clock_timestamp() and valid_until>=clock_timestamp();
  if v_active_count <> 1 then
    raise exception 'Expected exactly one currently active staging RPC proof key; found %', v_active_count;
  end if;
end;
$$;

create temporary table nx_hmac_negative_fixtures on commit drop as
with active_key as (
  select k.key_id, d.decrypted_secret
  from private.narmada_x_rpc_proof_keys k
  join vault.decrypted_secrets d on d.name=k.vault_secret_name
  where k.status='ACTIVE' and k.valid_from<=clock_timestamp() and k.valid_until>=clock_timestamp()
),
scenarios(scenario, issued_at, event_id, signed_reason, call_reason) as (
  values
    ('wrong_mac', date_trunc('milliseconds',clock_timestamp()), '123e4567-e89b-42d3-a456-426614174401'::uuid, 'negative test', 'negative test'),
    ('altered_argument', date_trunc('milliseconds',clock_timestamp()), '123e4567-e89b-42d3-a456-426614174402'::uuid, 'signed original reason', 'tampered reason'),
    ('stale_timestamp', date_trunc('milliseconds',clock_timestamp()-interval '6 minutes'), '123e4567-e89b-42d3-a456-426614174403'::uuid, 'negative test', 'negative test'),
    ('future_timestamp', date_trunc('milliseconds',clock_timestamp()+interval '31 seconds'), '123e4567-e89b-42d3-a456-426614174404'::uuid, 'negative test', 'negative test'),
    ('replayed_proof_uuid', date_trunc('milliseconds',clock_timestamp()), '123e4567-e89b-42d3-a456-426614174405'::uuid, 'negative test', 'negative test'),
    ('retired_key', date_trunc('milliseconds',clock_timestamp()), '123e4567-e89b-42d3-a456-426614174406'::uuid, 'negative test', 'negative test'),
    ('unknown_key', date_trunc('milliseconds',clock_timestamp()), '123e4567-e89b-42d3-a456-426614174407'::uuid, 'negative test', 'negative test')
),
framed as (
  select s.*, a.key_id,
    private.narmada_x_build_rpc_proof_frame(
      'revoke', a.key_id, s.issued_at,
      array['nx-hmac-test-target','nx-hmac-test-target-key','nx-hmac-test-actor',
            'nx-hmac-test-actor-key',s.signed_reason,s.event_id::text]
    ) as proof_frame,
    a.decrypted_secret
  from scenarios s cross join active_key a
)
select scenario, case when scenario='unknown_key' then 'narmada-x-unknown-test-key' else key_id end as key_id,
  issued_at, event_id, call_reason,
  case when scenario='wrong_mac' then repeat('0',64)
       else encode(extensions.hmac(proof_frame,decode(decrypted_secret,'hex'),'sha256'),'hex')
  end as proof_mac
from framed;

-- Snapshot permanent state before tests. The replay fixture below is the only
-- intentional proof-use row and is rolled back with the outer transaction.
create temporary table nx_hmac_negative_baseline on commit drop as
select
  (select count(*) from public.narmada_x_reviewer_keys) as reviewer_keys,
  (select count(*) from public.narmada_x_reviewer_key_events) as reviewer_events,
  (select count(*) from private.narmada_x_rpc_proof_uses) as proof_uses;

insert into private.narmada_x_rpc_proof_uses(proof_event_id,proof_key_id,operation,issued_at)
select event_id,key_id,'revoke',issued_at
from nx_hmac_negative_fixtures
where scenario='replayed_proof_uuid';

grant select on nx_hmac_negative_fixtures to service_role;

set local role service_role;

do $$
declare r record; v_message text; v_expected text;
begin
  for r in select * from pg_temp.nx_hmac_negative_fixtures where scenario not in ('retired_key','unknown_key') order by scenario loop
    v_expected := case
      when r.scenario in ('wrong_mac','altered_argument') then 'Reviewer RPC proof signature is invalid'
      when r.scenario in ('stale_timestamp','future_timestamp') then 'Reviewer RPC proof is outside allowed time window'
      when r.scenario='replayed_proof_uuid' then 'Reviewer RPC proof has already been used'
      else null end;
    begin
      perform public.revoke_narmada_x_reviewer_key(
        'nx-hmac-test-target','nx-hmac-test-target-key',
        'nx-hmac-test-actor','nx-hmac-test-actor-key',
        r.call_reason,r.event_id,r.key_id,r.issued_at,r.proof_mac
      );
      raise exception 'SECURITY FAILURE: % unexpectedly passed reviewer RPC proof verification', r.scenario;
    exception when others then
      get stacked diagnostics v_message = message_text;
      if v_expected is null or v_message not like '%'||v_expected||'%' then
        raise exception 'Unexpected % rejection; expected "%", received "%"', r.scenario, v_expected, v_message;
      end if;
      raise notice 'PASS: % rejected as expected', r.scenario;
    end;
  end loop;
end;
$$;

reset role;

-- Temporarily retire the sole staging proof key inside this outer transaction.
-- The key is restored before the final assertions; ROLLBACK is the final safety net.
do $$
declare v_rows integer;
begin
  update private.narmada_x_rpc_proof_keys
     set status='RETIRED', retired_at=clock_timestamp()
   where key_id=(select key_id from pg_temp.nx_hmac_negative_fixtures where scenario='retired_key')
     and status='ACTIVE';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Could not isolate exactly one proof key for retired-key test'; end if;
end;
$$;

set local role service_role;
do $$
declare r record; v_message text;
begin
  select * into r from pg_temp.nx_hmac_negative_fixtures where scenario='retired_key';
  begin
    perform public.revoke_narmada_x_reviewer_key(
      'nx-hmac-test-target','nx-hmac-test-target-key',
      'nx-hmac-test-actor','nx-hmac-test-actor-key',
      r.call_reason,r.event_id,r.key_id,r.issued_at,r.proof_mac
    );
    raise exception 'SECURITY FAILURE: retired HMAC proof key was accepted';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof key is not active%' then
      raise exception 'Unexpected retired-key rejection: %', v_message;
    end if;
    raise notice 'PASS: retired HMAC proof key rejected';
  end;
end;
$$;

reset role;
update private.narmada_x_rpc_proof_keys
   set status='ACTIVE', retired_at=null
 where key_id=(select key_id from pg_temp.nx_hmac_negative_fixtures where scenario='retired_key')
   and status='RETIRED';

-- Unknown key IDs must be rejected before any secret lookup or MAC comparison.
set local role service_role;
do $$
declare r record; v_message text;
begin
  select * into r from pg_temp.nx_hmac_negative_fixtures where scenario='unknown_key';
  begin
    perform public.revoke_narmada_x_reviewer_key(
      'nx-hmac-test-target','nx-hmac-test-target-key',
      'nx-hmac-test-actor','nx-hmac-test-actor-key',
      r.call_reason,r.event_id,r.key_id,r.issued_at,r.proof_mac
    );
    raise exception 'SECURITY FAILURE: unknown HMAC proof key was accepted';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof key is not active%' then
      raise exception 'Unexpected unknown-key rejection: %', v_message;
    end if;
    raise notice 'PASS: unknown HMAC proof key rejected';
  end;
end;
$$;
reset role;

do $$
declare v_keys bigint; v_events bigint; v_uses bigint; b record;
begin
  select * into b from pg_temp.nx_hmac_negative_baseline;
  select count(*) into v_keys from public.narmada_x_reviewer_keys;
  select count(*) into v_events from public.narmada_x_reviewer_key_events;
  select count(*) into v_uses from private.narmada_x_rpc_proof_uses;
  if v_keys <> b.reviewer_keys or v_events <> b.reviewer_events or v_uses <> b.proof_uses + 1 then
    raise exception 'Rollback invariant failed: keys %/% events %/% proof uses %/expected %',
      v_keys,b.reviewer_keys,v_events,b.reviewer_events,v_uses,b.proof_uses+1;
  end if;
  raise notice 'PASS: failed RPC attempts wrote no reviewer keys/events or proof-use rows';
end;
$$;

rollback;
