-- Disposable PostgreSQL integration test for Narmada X reviewer RPC HMAC.
-- This file is run only inside the ephemeral GitHub Actions postgres:16 service.
-- All records and the fixture HMAC key are synthetic; never reuse this key.
\set ON_ERROR_STOP on

-- Create only the minimum API roles expected by the Supabase migrations.
do $$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end
$$;

-- The fixture key is deliberately public test material, not a production secret.
insert into private.narmada_x_rpc_proof_keys
  (key_id,secret_hex,status,valid_from,valid_until)
values
  ('narmada-x-ci-only-key',repeat('1',64),'ACTIVE',clock_timestamp()-interval '1 day',clock_timestamp()+interval '1 day');

insert into public.narmada_x_reviewer_keys
  (reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until)
values
  ('nx-hmac-test-actor','nx-hmac-test-actor-key','-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',true,true,'ACTIVE',now()-interval '1 day',now()+interval '1 day'),
  ('nx-hmac-test-target','nx-hmac-test-target-key','-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',false,false,'ACTIVE',now()-interval '1 day',now()+interval '1 day'),
  ('nx-hmac-positive-rotate','nx-hmac-positive-old','-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',false,false,'ACTIVE',now()-interval '1 day',now()+interval '1 day'),
  ('nx-hmac-positive-revoke','nx-hmac-positive-revoke-key','-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',false,false,'ACTIVE',now()-interval '1 day',now()+interval '1 day');

begin;

create temporary table nx_hmac_positive_fixtures (
  operation text primary key,
  proof_key_id text not null,
  issued_at timestamptz not null,
  event_id uuid not null,
  second_event_id uuid,
  proof_mac text not null,
  valid_from timestamptz,
  valid_until timestamptz
) on commit drop;

-- Valid registration proof, including every argument in the canonical frame.
with args as (
  select
    date_trunc('milliseconds',clock_timestamp()) as issued_at,
    date_trunc('milliseconds',clock_timestamp()-interval '1 minute') as valid_from,
    date_trunc('milliseconds',clock_timestamp()+interval '1 day') as valid_until,
    '123e4567-e89b-42d3-a456-426614174501'::uuid as event_id
), framed as (
  select a.*, k.key_id,
    private.narmada_x_build_rpc_proof_frame('register',k.key_id,a.issued_at,
      array['nx-hmac-positive-register','nx-hmac-positive-register-key',
        '-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',
        'false','false',
        to_char(a.valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(a.valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'nx-hmac-test-actor','nx-hmac-test-actor-key','positive register test',a.event_id::text]) as frame,
    k.secret_hex
  from args a cross join private.narmada_x_rpc_proof_keys k
  where k.key_id='narmada-x-ci-only-key'
)
insert into nx_hmac_positive_fixtures
select 'register',key_id,issued_at,event_id,null,
  encode(extensions.hmac(frame,decode(secret_hex,'hex'),'sha256'),'hex'),valid_from,valid_until from framed;

-- Valid rotation proof. The new key must inherit the old key's exact capabilities.
with args as (
  select
    date_trunc('milliseconds',clock_timestamp()) as issued_at,
    date_trunc('milliseconds',clock_timestamp()-interval '1 minute') as valid_from,
    date_trunc('milliseconds',clock_timestamp()+interval '1 day') as valid_until,
    '123e4567-e89b-42d3-a456-426614174502'::uuid as registration_event_id,
    '123e4567-e89b-42d3-a456-426614174503'::uuid as retirement_event_id
), framed as (
  select a.*, k.key_id,
    private.narmada_x_build_rpc_proof_frame('rotate',k.key_id,a.issued_at,
      array['nx-hmac-positive-rotate','nx-hmac-positive-old','nx-hmac-positive-new',
        '-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',
        'false',
        to_char(a.valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(a.valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'nx-hmac-test-actor','nx-hmac-test-actor-key','positive rotate test',
        a.registration_event_id::text,a.retirement_event_id::text]) as frame,
    k.secret_hex
  from args a cross join private.narmada_x_rpc_proof_keys k
  where k.key_id='narmada-x-ci-only-key'
)
insert into nx_hmac_positive_fixtures
select 'rotate',key_id,issued_at,registration_event_id,retirement_event_id,
  encode(extensions.hmac(frame,decode(secret_hex,'hex'),'sha256'),'hex'),valid_from,valid_until from framed;

-- Valid revocation proof.
with args as (
  select date_trunc('milliseconds',clock_timestamp()) as issued_at,
    '123e4567-e89b-42d3-a456-426614174504'::uuid as event_id
), framed as (
  select a.*, k.key_id,
    private.narmada_x_build_rpc_proof_frame('revoke',k.key_id,a.issued_at,
      array['nx-hmac-positive-revoke','nx-hmac-positive-revoke-key',
        'nx-hmac-test-actor','nx-hmac-test-actor-key','positive revoke test',a.event_id::text]) as frame,
    k.secret_hex
  from args a cross join private.narmada_x_rpc_proof_keys k
  where k.key_id='narmada-x-ci-only-key'
)
insert into nx_hmac_positive_fixtures
select 'revoke',key_id,issued_at,event_id,null,
  encode(extensions.hmac(frame,decode(secret_hex,'hex'),'sha256'),'hex'),null,null from framed;

grant select on nx_hmac_positive_fixtures to service_role;
set local role service_role;

do $$
declare r record; v_result jsonb;
begin
  select * into r from pg_temp.nx_hmac_positive_fixtures where operation='register';
  v_result:=public.register_narmada_x_reviewer_key(
    'nx-hmac-positive-register','nx-hmac-positive-register-key',
    '-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',
    false,false,r.valid_from,r.valid_until,
    'nx-hmac-test-actor','nx-hmac-test-actor-key','positive register test',r.event_id,
    r.proof_key_id,r.issued_at,r.proof_mac);
  if v_result->>'status'<>'REGISTERED' then raise exception 'Valid HMAC registration did not succeed: %',v_result; end if;
  raise notice 'PASS: valid HMAC registration';

  select * into r from pg_temp.nx_hmac_positive_fixtures where operation='rotate';
  v_result:=public.rotate_narmada_x_reviewer_key(
    'nx-hmac-positive-rotate','nx-hmac-positive-old','nx-hmac-positive-new',
    '-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',
    false,r.valid_from,r.valid_until,
    'nx-hmac-test-actor','nx-hmac-test-actor-key','positive rotate test',
    r.event_id,r.second_event_id,r.proof_key_id,r.issued_at,r.proof_mac);
  if v_result->>'status'<>'ROTATED' then raise exception 'Valid HMAC rotation did not succeed: %',v_result; end if;
  raise notice 'PASS: valid HMAC rotation';

  select * into r from pg_temp.nx_hmac_positive_fixtures where operation='revoke';
  v_result:=public.revoke_narmada_x_reviewer_key(
    'nx-hmac-positive-revoke','nx-hmac-positive-revoke-key',
    'nx-hmac-test-actor','nx-hmac-test-actor-key','positive revoke test',
    r.event_id,r.proof_key_id,r.issued_at,r.proof_mac);
  if v_result->>'status'<>'REVOKED' then raise exception 'Valid HMAC revocation did not succeed: %',v_result; end if;
  raise notice 'PASS: valid HMAC revocation';
end;
$$;

reset role;

do $$
declare v_status text; v_count integer;
begin
  select status into v_status from public.narmada_x_reviewer_keys
    where reviewer_id='nx-hmac-positive-register' and key_id='nx-hmac-positive-register-key';
  if v_status is distinct from 'ACTIVE' then raise exception 'Registration state was not persisted'; end if;

  select status into v_status from public.narmada_x_reviewer_keys
    where reviewer_id='nx-hmac-positive-rotate' and key_id='nx-hmac-positive-old';
  if v_status is distinct from 'RETIRED' then raise exception 'Rotation did not retire old key'; end if;
  select status into v_status from public.narmada_x_reviewer_keys
    where reviewer_id='nx-hmac-positive-rotate' and key_id='nx-hmac-positive-new';
  if v_status is distinct from 'ACTIVE' then raise exception 'Rotation did not activate new key'; end if;

  select status into v_status from public.narmada_x_reviewer_keys
    where reviewer_id='nx-hmac-positive-revoke' and key_id='nx-hmac-positive-revoke-key';
  if v_status is distinct from 'REVOKED' then raise exception 'Revocation did not persist'; end if;

  select count(*) into v_count from private.narmada_x_rpc_proof_uses
    where proof_key_id='narmada-x-ci-only-key' and operation in ('register','rotate','revoke');
  if v_count<>3 then raise exception 'Expected 3 consumed proof UUIDs, found %',v_count; end if;

  if to_regprocedure('public.register_narmada_x_reviewer_key(text,text,text,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid)') is not null
     or to_regprocedure('public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid)') is not null
     or to_regprocedure('public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamp with time zone,timestamp with time zone,text,text,text,uuid,uuid)') is not null
     or to_regprocedure('public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid)') is not null then
    raise exception 'Legacy unsigned reviewer RPC overload still exists';
  end if;

  select count(*) into v_count from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in
      ('register_narmada_x_reviewer_key','rotate_narmada_x_reviewer_key','revoke_narmada_x_reviewer_key');
  if v_count<>3 then raise exception 'Expected exactly three signed reviewer RPC overloads, found %',v_count; end if;

  raise notice 'PASS: persisted reviewer lifecycle state, audit events, proof consumption and unsigned-overload removal';
end;
$$;


-- Owner-only capability RPC: exercise a real successful update and lifecycle event.
do $operator_positive$
declare v_result jsonb; v_event_count integer; v_register boolean; v_revoke boolean;
begin
  if current_user <> 'postgres' then
    raise exception 'CI operator positive test must execute as postgres';
  end if;

  v_result := public.operator_set_narmada_x_reviewer_capabilities(
    'nx-hmac-test-actor','nx-hmac-test-actor-key',false,false,
    'CI owner-only capability demotion',
    '123e4567-e89b-42d3-a456-426614174505'
  );
  if v_result->>'status' <> 'UPDATED' then
    raise exception 'Owner-only capability update failed: %',v_result;
  end if;

  select can_revoke_keys,can_register_keys into v_revoke,v_register
    from public.narmada_x_reviewer_keys
   where reviewer_id='nx-hmac-test-actor' and key_id='nx-hmac-test-actor-key';
  if v_revoke is distinct from false or v_register is distinct from false then
    raise exception 'Owner-only capability values were not persisted';
  end if;

  select count(*) into v_event_count
    from public.narmada_x_reviewer_key_events
   where event_id='123e4567-e89b-42d3-a456-426614174505'
     and event_type='KEY_CAPABILITIES_CHANGED'
     and actor_id='DATABASE_OPERATOR'
     and actor_key_id='POSTGRES_SQL_EDITOR';
  if v_event_count <> 1 then
    raise exception 'Expected exactly one operator capability lifecycle event, found %',v_event_count;
  end if;
  raise notice 'PASS: postgres operator changes capabilities and records lifecycle event';
end;
$operator_positive$;

-- API roles must not be able to execute the operator-only capability function.
do $operator_api_denial$
begin
  if has_function_privilege('service_role',
       'public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)',
       'EXECUTE')
     or has_function_privilege('anon',
       'public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)',
       'EXECUTE')
     or has_function_privilege('authenticated',
       'public.operator_set_narmada_x_reviewer_capabilities(text,text,boolean,boolean,text,uuid)',
       'EXECUTE') then
    raise exception 'API role unexpectedly has operator capability EXECUTE';
  end if;
end;
$operator_api_denial$;

set local role service_role;
do $operator_direct_call_denial$
begin
  begin
    perform public.operator_set_narmada_x_reviewer_capabilities(
      'nx-hmac-test-actor','nx-hmac-test-actor-key',true,true,
      'unauthorized CI API attempt',
      '123e4567-e89b-42d3-a456-426614174506'
    );
    raise exception 'SECURITY FAILURE: service_role executed owner-only capability function';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role direct call to owner-only capability function denied';
  end;
end;
$operator_direct_call_denial$;
reset role;

commit;
