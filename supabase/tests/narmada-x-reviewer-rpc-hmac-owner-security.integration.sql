-- Disposable PostgreSQL ownership/privilege test for reviewer HMAC SECURITY DEFINER RPCs.
-- This deliberately transfers only CI database objects to a NOLOGIN, non-superuser owner.
-- It proves service_role can use the signed RPCs through the definer boundary while
-- remaining unable to read the private proof registry or invoke internal helpers directly.
-- Never run against a production or shared database.

begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname='nx_hmac_ci_owner') then
    create role nx_hmac_ci_owner nologin nosuperuser nocreatedb nocreaterole noreplication;
  end if;
end;
$$;

-- A function/table owner must have CREATE on its containing schema during ownership transfer.
grant create on schema public to nx_hmac_ci_owner;
alter schema private owner to nx_hmac_ci_owner;
grant usage on schema extensions to nx_hmac_ci_owner;
grant execute on function extensions.hmac(bytea,bytea,text) to nx_hmac_ci_owner;

alter table public.narmada_x_reviewer_keys owner to nx_hmac_ci_owner;
alter table public.narmada_x_reviewer_key_events owner to nx_hmac_ci_owner;
alter table private.narmada_x_rpc_proof_keys owner to nx_hmac_ci_owner;
alter table private.narmada_x_rpc_proof_uses owner to nx_hmac_ci_owner;

alter function public.prevent_narmada_x_reviewer_key_event_mutation() owner to nx_hmac_ci_owner;
alter function private.narmada_x_prevent_rpc_proof_use_mutation() owner to nx_hmac_ci_owner;
alter function private.narmada_x_encode_rpc_field(text) owner to nx_hmac_ci_owner;
alter function private.narmada_x_build_rpc_proof_frame(text,text,timestamptz,text[]) owner to nx_hmac_ci_owner;
alter function private.narmada_x_verify_rpc_proof(text,text,timestamptz,text,bytea,uuid) owner to nx_hmac_ci_owner;

alter function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) owner to nx_hmac_ci_owner;
alter function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) owner to nx_hmac_ci_owner;
alter function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) owner to nx_hmac_ci_owner;
revoke create on schema public from nx_hmac_ci_owner;

do $$
declare
  v_bad integer;
begin
  if (select rolsuper or rolcanlogin from pg_roles where rolname='nx_hmac_ci_owner') then
    raise exception 'SECURITY FAILURE: definer owner must be NOLOGIN and non-superuser';
  end if;

  if pg_has_role('service_role','nx_hmac_ci_owner','MEMBER')
     or pg_has_role('anon','nx_hmac_ci_owner','MEMBER')
     or pg_has_role('authenticated','nx_hmac_ci_owner','MEMBER') then
    raise exception 'SECURITY FAILURE: an API role can assume the definer owner role';
  end if;

  select count(*) into v_bad
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
    and p.proname in (
      'register_narmada_x_reviewer_key',
      'rotate_narmada_x_reviewer_key',
      'revoke_narmada_x_reviewer_key'
    )
    and (
      pg_catalog.pg_get_userbyid(p.proowner)<>'nx_hmac_ci_owner'
      or p.prosecdef is not true
      or coalesce(array_to_string(p.proconfig,','),'') not like '%search_path=""%'
    );
  if v_bad<>0 then
    raise exception 'SECURITY FAILURE: signed RPC owner, SECURITY DEFINER, or empty search_path invariant failed';
  end if;

  if not has_function_privilege('service_role',
       to_regprocedure('public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text)'),'EXECUTE')
     or not has_function_privilege('service_role',
       to_regprocedure('public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text)'),'EXECUTE')
     or not has_function_privilege('service_role',
       to_regprocedure('public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text)'),'EXECUTE') then
    raise exception 'SECURITY FAILURE: service_role is missing an intended signed RPC execute grant';
  end if;

  if has_function_privilege('anon',
       to_regprocedure('public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text)'),'EXECUTE')
     or has_function_privilege('authenticated',
       to_regprocedure('public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text)'),'EXECUTE')
     or has_function_privilege('anon',
       to_regprocedure('public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text)'),'EXECUTE')
     or has_function_privilege('authenticated',
       to_regprocedure('public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text)'),'EXECUTE')
     or has_function_privilege('anon',
       to_regprocedure('public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text)'),'EXECUTE')
     or has_function_privilege('authenticated',
       to_regprocedure('public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text)'),'EXECUTE') then
    raise exception 'SECURITY FAILURE: anon/authenticated can execute a signed reviewer RPC';
  end if;

  if has_function_privilege('service_role',
       to_regprocedure('public.bootstrap_narmada_x_first_reviewer(text,text,text,timestamptz,timestamptz,text,uuid)'),'EXECUTE') then
    raise exception 'SECURITY FAILURE: service_role can execute the SQL-operator-only bootstrap RPC';
  end if;

  if has_schema_privilege('service_role','private','USAGE')
     or has_table_privilege('service_role','private.narmada_x_rpc_proof_keys','SELECT')
     or has_table_privilege('service_role','private.narmada_x_rpc_proof_uses','SELECT')
     or has_table_privilege('service_role','private.narmada_x_rpc_proof_uses','INSERT') then
    raise exception 'SECURITY FAILURE: service_role has direct access to private proof storage';
  end if;

  raise notice 'PASS: non-superuser NOLOGIN definer ownership and RPC privilege boundaries';
end;
$$;

create temporary table nx_owner_security_baseline on commit drop as
select
  (select count(*) from public.narmada_x_reviewer_keys) as reviewer_keys,
  (select count(*) from public.narmada_x_reviewer_key_events) as reviewer_events,
  (select count(*) from private.narmada_x_rpc_proof_uses) as proof_uses;

set local role service_role;

do $$
declare
  v_message text;
  v_issued_at timestamptz := date_trunc('milliseconds',clock_timestamp());
  v_valid_from timestamptz := date_trunc('milliseconds',clock_timestamp()-interval '1 minute');
  v_valid_until timestamptz := date_trunc('milliseconds',clock_timestamp()+interval '1 day');
begin
  -- Direct reads must fail even though the signed SECURITY DEFINER RPC can read the same registry.
  begin
    perform 1 from private.narmada_x_rpc_proof_keys;
    raise exception 'SECURITY FAILURE: service_role read the private proof-key registry directly';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role cannot read private proof-key registry directly';
  end;

  begin
    perform 1 from private.narmada_x_rpc_proof_uses;
    raise exception 'SECURITY FAILURE: service_role read the private proof-use ledger directly';
  exception when insufficient_privilege then
    raise notice 'PASS: service_role cannot read private proof-use ledger directly';
  end;

  -- A well-formed but incorrect MAC must reach private proof-key lookup and fail there.
  -- A permission error here would expose a broken definer-owner/privilege arrangement.
  begin
    perform public.register_narmada_x_reviewer_key(
      'nx-owner-negative-register','nx-owner-negative-register-key',
      E'-----BEGIN PUBLIC KEY-----\\nZmFrZQ==\\n-----END PUBLIC KEY-----',
      false,false,v_valid_from,v_valid_until,
      'nx-hmac-test-actor','nx-hmac-test-actor-key','owner security test',
      '123e4567-e89b-42d3-a456-426614174511',
      'narmada-x-ci-only-key',v_issued_at,repeat('0',64)
    );
    raise exception 'SECURITY FAILURE: invalid registration proof was accepted';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof signature is invalid%' then
      raise exception 'Unexpected registration result under non-superuser owner: %',v_message;
    end if;
  end;

  begin
    perform public.rotate_narmada_x_reviewer_key(
      'nx-hmac-test-target','nx-hmac-test-target-key','nx-owner-negative-rotate-key',
      E'-----BEGIN PUBLIC KEY-----\\nZmFrZQ==\\n-----END PUBLIC KEY-----',
      false,v_valid_from,v_valid_until,
      'nx-hmac-test-actor','nx-hmac-test-actor-key','owner security test',
      '123e4567-e89b-42d3-a456-426614174512',
      '123e4567-e89b-42d3-a456-426614174513',
      'narmada-x-ci-only-key',v_issued_at,repeat('0',64)
    );
    raise exception 'SECURITY FAILURE: invalid rotation proof was accepted';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof signature is invalid%' then
      raise exception 'Unexpected rotation result under non-superuser owner: %',v_message;
    end if;
  end;

  begin
    perform public.revoke_narmada_x_reviewer_key(
      'nx-hmac-test-target','nx-hmac-test-target-key',
      'nx-hmac-test-actor','nx-hmac-test-actor-key','owner security test',
      '123e4567-e89b-42d3-a456-426614174514',
      'narmada-x-ci-only-key',v_issued_at,repeat('0',64)
    );
    raise exception 'SECURITY FAILURE: invalid revocation proof was accepted';
  exception when others then
    get stacked diagnostics v_message = message_text;
    if v_message not like '%Reviewer RPC proof signature is invalid%' then
      raise exception 'Unexpected revocation result under non-superuser owner: %',v_message;
    end if;
  end;
end;
$$;

reset role;

do $$
declare
  v_keys bigint;
  v_events bigint;
  v_uses bigint;
  v_baseline record;
begin
  select * into v_baseline from nx_owner_security_baseline;
  select count(*) into v_keys from public.narmada_x_reviewer_keys;
  select count(*) into v_events from public.narmada_x_reviewer_key_events;
  select count(*) into v_uses from private.narmada_x_rpc_proof_uses;
  if v_keys<>v_baseline.reviewer_keys
     or v_events<>v_baseline.reviewer_events
     or v_uses<>v_baseline.proof_uses then
    raise exception 'SECURITY FAILURE: invalid proof attempts changed durable state';
  end if;
  raise notice 'PASS: non-superuser owner executed signed RPC path without invalid-proof writes';
end;
$$;

rollback;
