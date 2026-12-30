-- Disposable PostgreSQL integration test for atomic reviewer authorization + audit issuance.
\set ON_ERROR_STOP on

begin;

do $owner_checks$
declare v_owner text; v_role record;
begin
  select pg_catalog.pg_get_userbyid(p.proowner) into v_owner
    from pg_catalog.pg_proc p
   where p.oid='public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)'::regprocedure;
  if v_owner <> 'nx_resolution_owner' then
    raise exception 'Resolution RPC owner mismatch: %',v_owner;
  end if;
  select * into v_role from pg_catalog.pg_roles where rolname='nx_resolution_owner';
  if v_role.rolcanlogin or v_role.rolsuper or v_role.rolcreatedb or v_role.rolcreaterole
     or v_role.rolreplication or v_role.rolbypassrls or v_role.rolinherit then
    raise exception 'nx_resolution_owner has unsafe role attributes';
  end if;
  if not has_table_privilege('nx_resolution_owner','public.narmada_x_reviewer_keys','SELECT')
     or has_table_privilege('nx_resolution_owner','public.narmada_x_reviewer_keys','UPDATE')
     or has_table_privilege('nx_resolution_owner','public.narmada_x_reviewer_keys','DELETE')
     or not has_table_privilege('nx_resolution_owner','public.narmada_x_audit_events','INSERT')
     or has_table_privilege('nx_resolution_owner','public.narmada_x_audit_events','SELECT')
     or has_table_privilege('nx_resolution_owner','public.narmada_x_audit_events','UPDATE')
     or has_table_privilege('nx_resolution_owner','public.narmada_x_audit_events','DELETE') then
    raise exception 'Resolution owner has broader privileges than required';
  end if;
  if not has_function_privilege('service_role',
    'public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)','EXECUTE')
     or has_function_privilege('anon',
    'public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)','EXECUTE')
     or has_function_privilege('authenticated',
    'public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)','EXECUTE') then
    raise exception 'Resolution RPC execute grants are not restricted to service_role';
  end if;
  if not exists(select 1 from pg_catalog.pg_policies
    where schemaname='public' and tablename='narmada_x_reviewer_keys'
      and policyname='narmada_x_resolution_owner_read' and roles::text[] @> array['nx_resolution_owner']::text[]) then
    raise exception 'Reviewer registry RLS policy is missing';
  end if;
  if not exists(select 1 from pg_catalog.pg_policies
    where schemaname='public' and tablename='narmada_x_audit_events'
      and policyname='narmada_x_resolution_owner_insert' and roles::text[] @> array['nx_resolution_owner']::text[]) then
    raise exception 'Audit insert RLS policy is missing';
  end if;
  raise notice 'PASS: dedicated owner, narrow ACL/RLS, and service-role-only RPC execution';
end;
$owner_checks$;

insert into public.narmada_x_reviewer_keys
  (reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until)
values
  ('nx-atomic-ci-reviewer','nx-atomic-ci-key',
   '-----BEGIN PUBLIC KEY-----' || E'\n' || 'ZmFrZQ==' || E'\n' || '-----END PUBLIC KEY-----',
   false,false,'ACTIVE',clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour');

set local role service_role;
select public.record_narmada_x_village_identity_resolution(
  '123e4567-e89b-42d3-a456-426614174801',
  'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION','789',
  '{"status":"VERIFIED","reviewer":{"reviewerId":"nx-atomic-ci-reviewer","keyId":"nx-atomic-ci-key"}}'::jsonb,
  'VERIFIED','nx-atomic-ci-reviewer','nx-atomic-ci-key'
);
reset role;

set local role service_role;
select public.record_narmada_x_village_identity_resolution(
  '123e4567-e89b-42d3-a456-426614174803',
  'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION','UNRESOLVED_VILLAGE_IDENTITY',
  '{"status":"PENDING","reviewer":null}'::jsonb,
  'PENDING',null,null
);
reset role;

do $verified_assertion$
begin
  if not exists(select 1 from public.narmada_x_audit_events
    where event_id='123e4567-e89b-42d3-a456-426614174801'
      and details->>'status'='VERIFIED') then
    raise exception 'Atomic VERIFIED audit row was not inserted';
  end if;
end;
$verified_assertion$;

update public.narmada_x_reviewer_keys set status='REVOKED',
  revoked_at=clock_timestamp(),revoked_by='CI',revocation_reason='synthetic concurrency fixture'
 where reviewer_id='nx-atomic-ci-reviewer' and key_id='nx-atomic-ci-key';

set local role service_role;
do $revoked_denial$
begin
  begin
    perform public.record_narmada_x_village_identity_resolution(
      '123e4567-e89b-42d3-a456-426614174802',
      'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION','789',
      '{"status":"VERIFIED"}'::jsonb,'VERIFIED','nx-atomic-ci-reviewer','nx-atomic-ci-key'
    );
    raise exception 'SECURITY FAILURE: revoked reviewer issued VERIFIED result';
  exception when raise_exception then
    if sqlerrm = 'SECURITY FAILURE: revoked reviewer issued VERIFIED result' then raise; end if;
    raise notice 'PASS: revoked reviewer cannot issue VERIFIED';
  end;
end;
$revoked_denial$;
reset role;

do $no_audit_after_revoke$
begin
  if exists(select 1 from public.narmada_x_audit_events
    where event_id='123e4567-e89b-42d3-a456-426614174802') then
    raise exception 'Audit row exists for rejected revoked reviewer issuance';
  end if;
end;
$no_audit_after_revoke$;

rollback;
