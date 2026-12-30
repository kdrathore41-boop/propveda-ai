-- Atomic Narmada X village-identity issuance and immutable audit insertion.
-- Requires a separately provisioned, non-login nx_resolution_owner role.
-- The owner receives only reviewer-key SELECT and audit-event INSERT, each constrained by RLS.

begin;

do $preflight$
declare v_owner oid; v_bad boolean;
begin
  select oid into v_owner from pg_catalog.pg_roles where rolname='nx_resolution_owner';
  if v_owner is null then
    raise exception 'Required role nx_resolution_owner is missing; provision it securely before migration';
  end if;
  select (rolcanlogin or rolsuper or rolcreatedb or rolcreaterole or rolreplication
          or rolbypassrls or rolinherit) into v_bad
  from pg_catalog.pg_roles where oid=v_owner;
  if v_bad is distinct from false then
    raise exception 'nx_resolution_owner must be NOLOGIN, NOINHERIT, non-superuser, non-BYPASSRLS, and have no elevated role attributes';
  end if;
  if exists (select 1 from pg_catalog.pg_auth_members where roleid=v_owner or member=v_owner) then
    raise exception 'nx_resolution_owner must have no role memberships or member roles';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname='service_role')
     or to_regclass('public.narmada_x_reviewer_keys') is null
     or to_regclass('public.narmada_x_audit_events') is null then
    raise exception 'Required reviewer registry, audit table, or service_role is missing';
  end if;
end;
$preflight$;

grant usage on schema public to nx_resolution_owner;
grant select on public.narmada_x_reviewer_keys to nx_resolution_owner;
drop policy if exists narmada_x_resolution_owner_read on public.narmada_x_reviewer_keys;
create policy narmada_x_resolution_owner_read
  on public.narmada_x_reviewer_keys for select to nx_resolution_owner using (true);

grant insert on public.narmada_x_audit_events to nx_resolution_owner;
drop policy if exists narmada_x_resolution_owner_insert on public.narmada_x_audit_events;
create policy narmada_x_resolution_owner_insert
  on public.narmada_x_audit_events for insert to nx_resolution_owner with check (true);

create or replace function public.record_narmada_x_village_identity_resolution(
  p_event_id uuid,
  p_action text,
  p_entity_id text,
  p_details jsonb,
  p_status text,
  p_reviewer_id text,
  p_key_id text
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_now timestamptz;
  v_key public.narmada_x_reviewer_keys%rowtype;
begin
  if p_event_id is null
     or p_action is distinct from 'NARMADA_X_VILLAGE_IDENTITY_RESOLUTION'
     or p_entity_id is null or pg_catalog.length(pg_catalog.btrim(p_entity_id)) not between 1 and 200
     or p_details is null or pg_catalog.jsonb_typeof(p_details) is distinct from 'object'
     or p_status is null or p_status not in ('VERIFIED','CANDIDATE','CONFLICT','PENDING') then
    raise exception 'Invalid Narmada X resolution audit request';
  end if;

  if p_status = 'VERIFIED' then
    if p_reviewer_id is null or pg_catalog.length(pg_catalog.btrim(p_reviewer_id)) not between 1 and 120
       or p_key_id is null or pg_catalog.length(pg_catalog.btrim(p_key_id)) not between 1 and 120 then
      raise exception 'VERIFIED issuance requires a reviewer identity and key';
    end if;

    perform pg_catalog.pg_advisory_xact_lock_shared(
      pg_catalog.hashtextextended(p_reviewer_id || E'\x1f' || p_key_id,741920282)
    );
    select * into v_key
      from public.narmada_x_reviewer_keys
     where reviewer_id = p_reviewer_id and key_id = p_key_id;

    if not found then
      raise exception 'Reviewer key is not currently active';
    end if;

    v_now := pg_catalog.clock_timestamp();
    if v_key.status <> 'ACTIVE' or v_now < v_key.valid_from or v_now > v_key.valid_until then
      raise exception 'Reviewer key is not currently active';
    end if;
  else
    if p_reviewer_id is not null or p_key_id is not null then
      raise exception 'Non-VERIFIED resolution cannot assert reviewer authority';
    end if;
    v_now := pg_catalog.clock_timestamp();
  end if;

  insert into public.narmada_x_audit_events(event_id,action,entity_id,details,created_at)
  values(p_event_id,p_action,pg_catalog.btrim(p_entity_id),p_details,v_now);

  return pg_catalog.jsonb_build_object(
    'status',p_status,'event_id',p_event_id,'created_at',v_now
  );
end;
$function$;

grant create on schema public to nx_resolution_owner;
alter function public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)
  owner to nx_resolution_owner;
revoke create on schema public from nx_resolution_owner;

revoke all on function public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)
  from public, anon, authenticated;
grant execute on function public.record_narmada_x_village_identity_resolution(uuid,text,text,jsonb,text,text,text)
  to service_role;

-- Recreate the operator-only bootstrap with its validity check after the advisory lock.
create or replace function public.bootstrap_narmada_x_first_reviewer(
  p_reviewer_id text,p_key_id text,p_public_key_pem text,p_valid_from timestamptz,
  p_valid_until timestamptz,p_reason text,p_event_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=''
as $bootstrap$
declare v_now timestamptz;
begin
  if p_reviewer_id is null or pg_catalog.length(pg_catalog.btrim(p_reviewer_id)) not between 1 and 120
     or p_key_id is null or pg_catalog.length(pg_catalog.btrim(p_key_id)) not between 1 and 120
     or p_public_key_pem is null or pg_catalog.length(p_public_key_pem)>4096
     or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
     or pg_catalog.strpos(p_public_key_pem,'PRIVATE KEY')>0
     or p_valid_from is null or p_valid_until is null or p_valid_from>=p_valid_until
     or p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 1 and 500
     or p_event_id is null then
    raise exception 'Invalid initial reviewer bootstrap request';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(741920281);
  v_now:=pg_catalog.clock_timestamp();
  if p_valid_from>v_now or p_valid_until<=v_now then
    raise exception 'Initial reviewer validity window has elapsed';
  end if;
  if exists(select 1 from public.narmada_x_reviewer_keys)
     or exists(select 1 from public.narmada_x_reviewer_key_events) then
    raise exception 'Reviewer trust bootstrap has already been consumed';
  end if;
  insert into public.narmada_x_reviewer_keys(
    reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at
  ) values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,true,true,'ACTIVE',p_valid_from,p_valid_until,v_now);
  insert into public.narmada_x_reviewer_key_events(
    event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at
  ) values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_BOOTSTRAPPED',
    'SYSTEM_BOOTSTRAP','SYSTEM_BOOTSTRAP',pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
  return pg_catalog.jsonb_build_object('status','BOOTSTRAPPED','event_id',p_event_id,
    'reviewer_id',pg_catalog.btrim(p_reviewer_id),'key_id',pg_catalog.btrim(p_key_id));
end;
$bootstrap$;

revoke all on function public.bootstrap_narmada_x_first_reviewer(text,text,text,timestamptz,timestamptz,text,uuid)
  from public,anon,authenticated,service_role;

commit;
