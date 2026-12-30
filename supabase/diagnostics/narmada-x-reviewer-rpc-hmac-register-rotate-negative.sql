-- STAGING-ONLY HMAC argument-binding tests for register and rotate reviewer RPCs.
-- Run as the Supabase SQL operator on a disposable staging project AFTER migration 006
-- and after exactly one ACTIVE proof key has been provisioned.
-- Each fixture receives a valid MAC for its original arguments; the RPC call then
-- changes only the reason. Both operations must reject before actor lookup or writes.
-- The outer transaction is rolled back. Never run against production.

begin;

do $$
declare v_count integer;
begin
  select count(*) into v_count
  from private.narmada_x_rpc_proof_keys
  where status='ACTIVE' and valid_from<=clock_timestamp() and valid_until>=clock_timestamp();
  if v_count <> 1 then
    raise exception 'Expected exactly one active staging proof key; found %', v_count;
  end if;
end;
$$;

create temporary table nx_register_hmac_fixture on commit drop as
with k as (
  select key_id, secret_hex from private.narmada_x_rpc_proof_keys
  where status='ACTIVE' and valid_from<=clock_timestamp() and valid_until>=clock_timestamp()
), args as (
  select
    'nx-hmac-register-test-reviewer'::text as reviewer_id,
    'nx-hmac-register-test-key'::text as key_id,
    E'-----BEGIN PUBLIC KEY-----\nZmFrZQ==\n-----END PUBLIC KEY-----'::text as public_key_pem,
    false as can_revoke, true as can_register,
    date_trunc('milliseconds',clock_timestamp()-interval '1 minute') as valid_from,
    date_trunc('milliseconds',clock_timestamp()+interval '1 day') as valid_until,
    'nx-hmac-test-actor'::text as actor_id,
    'nx-hmac-test-actor-key'::text as actor_key_id,
    'signed register reason'::text as signed_reason,
    '123e4567-e89b-42d3-a456-426614174421'::uuid as event_id,
    date_trunc('milliseconds',clock_timestamp()) as issued_at
), framed as (
  select k.key_id as proof_key_id, k.secret_hex, a.*,
    private.narmada_x_build_rpc_proof_frame(
      'register',k.key_id,a.issued_at,
      array[a.reviewer_id,a.key_id,a.public_key_pem,a.can_revoke::text,a.can_register::text,
        to_char(a.valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(a.valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        a.actor_id,a.actor_key_id,a.signed_reason,a.event_id::text]
    ) as proof_frame
  from k cross join args a
)
select proof_key_id,reviewer_id,key_id,public_key_pem,can_revoke,can_register,valid_from,valid_until,
  actor_id,actor_key_id,signed_reason,event_id,issued_at,
  encode(extensions.hmac(proof_frame,decode(secret_hex,'hex'),'sha256'),'hex') as proof_mac
from framed;

create temporary table nx_rotate_hmac_fixture on commit drop as
with k as (
  select key_id, secret_hex from private.narmada_x_rpc_proof_keys
  where status='ACTIVE' and valid_from<=clock_timestamp() and valid_until>=clock_timestamp()
), args as (
  select
    'nx-hmac-rotate-test-reviewer'::text as reviewer_id,
    'nx-hmac-rotate-old-key'::text as old_key_id,
    'nx-hmac-rotate-new-key'::text as new_key_id,
    E'-----BEGIN PUBLIC KEY-----\nZmFrZQ==\n-----END PUBLIC KEY-----'::text as public_key_pem,
    false as can_revoke,
    date_trunc('milliseconds',clock_timestamp()-interval '1 minute') as valid_from,
    date_trunc('milliseconds',clock_timestamp()+interval '1 day') as valid_until,
    'nx-hmac-test-actor'::text as actor_id,
    'nx-hmac-test-actor-key'::text as actor_key_id,
    'signed rotate reason'::text as signed_reason,
    '123e4567-e89b-42d3-a456-426614174422'::uuid as registration_event_id,
    '123e4567-e89b-42d3-a456-426614174423'::uuid as retirement_event_id,
    date_trunc('milliseconds',clock_timestamp()) as issued_at
), framed as (
  select k.key_id as proof_key_id, k.secret_hex, a.*,
    private.narmada_x_build_rpc_proof_frame(
      'rotate',k.key_id,a.issued_at,
      array[a.reviewer_id,a.old_key_id,a.new_key_id,a.public_key_pem,a.can_revoke::text,
        to_char(a.valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(a.valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        a.actor_id,a.actor_key_id,a.signed_reason,a.registration_event_id::text,a.retirement_event_id::text]
    ) as proof_frame
  from k cross join args a
)
select proof_key_id,reviewer_id,old_key_id,new_key_id,public_key_pem,can_revoke,valid_from,valid_until,
  actor_id,actor_key_id,signed_reason,registration_event_id,retirement_event_id,issued_at,
  encode(extensions.hmac(proof_frame,decode(secret_hex,'hex'),'sha256'),'hex') as proof_mac
from framed;

create temporary table nx_lifecycle_hmac_baseline on commit drop as
select
  (select count(*) from public.narmada_x_reviewer_keys) as reviewer_keys,
  (select count(*) from public.narmada_x_reviewer_key_events) as reviewer_events,
  (select count(*) from private.narmada_x_rpc_proof_uses) as proof_uses;

grant select on nx_register_hmac_fixture,nx_rotate_hmac_fixture to service_role;
set local role service_role;

do $$
declare r record; v_message text;
begin
  select * into r from pg_temp.nx_register_hmac_fixture;
  begin
    perform public.register_narmada_x_reviewer_key(
      r.reviewer_id,r.key_id,r.public_key_pem,r.can_revoke,r.can_register,
      r.valid_from,r.valid_until,r.actor_id,r.actor_key_id,
      r.signed_reason || ' tampered',r.event_id,r.proof_key_id,r.issued_at,r.proof_mac
    );
    raise exception 'SECURITY FAILURE: register accepted an altered signed argument';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof signature is invalid%' then
      raise exception 'Unexpected register altered-argument rejection: %',v_message;
    end if;
    raise notice 'PASS: register rejects altered signed argument';
  end;

  select * into r from pg_temp.nx_rotate_hmac_fixture;
  begin
    perform public.rotate_narmada_x_reviewer_key(
      r.reviewer_id,r.old_key_id,r.new_key_id,r.public_key_pem,r.can_revoke,
      r.valid_from,r.valid_until,r.actor_id,r.actor_key_id,
      r.signed_reason || ' tampered',r.registration_event_id,r.retirement_event_id,
      r.proof_key_id,r.issued_at,r.proof_mac
    );
    raise exception 'SECURITY FAILURE: rotate accepted an altered signed argument';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof signature is invalid%' then
      raise exception 'Unexpected rotate altered-argument rejection: %',v_message;
    end if;
    raise notice 'PASS: rotate rejects altered signed argument';
  end;
end;
$$;

reset role;

do $$
declare v_keys bigint; v_events bigint; v_uses bigint; b record;
begin
  select * into b from pg_temp.nx_lifecycle_hmac_baseline;
  select count(*) into v_keys from public.narmada_x_reviewer_keys;
  select count(*) into v_events from public.narmada_x_reviewer_key_events;
  select count(*) into v_uses from private.narmada_x_rpc_proof_uses;
  if v_keys<>b.reviewer_keys or v_events<>b.reviewer_events or v_uses<>b.proof_uses then
    raise exception 'Rollback invariant failed: reviewer keys %/%, events %/%, proof uses %/%',
      v_keys,b.reviewer_keys,v_events,b.reviewer_events,v_uses,b.proof_uses;
  end if;
  raise notice 'PASS: altered register/rotate calls made no persistent reviewer or proof-use writes';
end;
$$;

rollback;
