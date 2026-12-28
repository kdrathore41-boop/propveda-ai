-- Database-verifiable HMAC proofs for reviewer-key SECURITY DEFINER RPCs.
-- No secret is committed. Matching 32-byte hex keys must be provisioned separately
-- into the locked private proof-key registry and trusted server environment.
-- Do not use Supabase Vault: service_role has default SELECT/DELETE access to Vault secrets.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
alter extension pgcrypto set schema extensions;

do $$
begin
  if not exists (select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace
                 where e.extname='pgcrypto' and n.nspname='extensions') then
    raise exception 'pgcrypto must be installed in extensions schema';
  end if;
end;
$$;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create table if not exists private.narmada_x_rpc_proof_keys (
  key_id text primary key check (key_id ~ '^[A-Za-z0-9._-]{1,80}$'),
  secret_hex text not null check (secret_hex ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('ACTIVE','RETIRED')),
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  check (valid_from < valid_until),
  check ((status='ACTIVE' and retired_at is null) or (status='RETIRED' and retired_at is not null))
);
revoke all on private.narmada_x_rpc_proof_keys from public, anon, authenticated, service_role;

create table if not exists private.narmada_x_rpc_proof_uses (
  proof_event_id uuid primary key,
  proof_key_id text not null,
  operation text not null check (operation in ('register','rotate','revoke')),
  issued_at timestamptz not null,
  consumed_at timestamptz not null default now()
);
revoke all on private.narmada_x_rpc_proof_uses from public, anon, authenticated, service_role;

create or replace function private.narmada_x_prevent_rpc_proof_use_mutation()
returns trigger
language plpgsql
security invoker
set search_path=''
as $$
begin
  raise exception 'Reviewer RPC proof-use records are append-only';
end;
$$;
revoke all on function private.narmada_x_prevent_rpc_proof_use_mutation() from public, anon, authenticated, service_role;
drop trigger if exists narmada_x_rpc_proof_uses_no_mutation on private.narmada_x_rpc_proof_uses;
create trigger narmada_x_rpc_proof_uses_no_mutation
before update or delete on private.narmada_x_rpc_proof_uses
for each row execute function private.narmada_x_prevent_rpc_proof_use_mutation();

create or replace function private.narmada_x_encode_rpc_field(p_value text)
returns bytea language plpgsql immutable strict set search_path=''
as $$
begin
  -- Match the Node proof-frame builder: reject non-NFC text rather than
  -- allowing visually identical Unicode strings to produce distinct frames.
  if pg_catalog.normalize(p_value, NFC) <> p_value then
    raise exception 'Reviewer RPC proof fields must be NFC-normalized';
  end if;
  return pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(p_value,'UTF8')))
         || pg_catalog.convert_to(p_value,'UTF8');
end;
$$;
revoke all on function private.narmada_x_encode_rpc_field(text) from public, anon, authenticated, service_role;

create or replace function private.narmada_x_build_rpc_proof_frame(
  p_operation text,p_proof_key_id text,p_proof_issued_at timestamptz,p_arguments text[]
) returns bytea language plpgsql immutable set search_path=''
as $$
declare
  v_frame bytea; v_value text; v_issued text; v_index integer:=0; v_limit integer;
  v_limits integer[]; v_expected_count integer;
begin
  if p_operation not in ('register','rotate','revoke') or p_proof_key_id is null
     or p_proof_key_id !~ '^[A-Za-z0-9._-]{1,80}$' or p_proof_issued_at is null
     or not pg_catalog.isfinite(p_proof_issued_at) or p_arguments is null then
    raise exception 'Invalid reviewer RPC proof frame';
  end if;
  if pg_catalog.date_trunc('milliseconds',p_proof_issued_at)<>p_proof_issued_at then
    raise exception 'Reviewer RPC proof timestamp must have millisecond precision';
  end if;
  case p_operation
    when 'revoke' then v_limits:=array[120,120,120,120,500,36];
    when 'register' then v_limits:=array[120,120,4096,5,5,24,24,120,120,500,36];
    when 'rotate' then v_limits:=array[120,120,120,4096,5,24,24,120,120,500,36,36];
  end case;
  v_expected_count:=pg_catalog.cardinality(v_limits);
  if pg_catalog.cardinality(p_arguments)<>v_expected_count then
    raise exception 'Invalid reviewer RPC proof argument count';
  end if;
  v_issued:=pg_catalog.to_char(p_proof_issued_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  if pg_catalog.octet_length(pg_catalog.convert_to(v_issued,'UTF8'))<>24
     or pg_catalog.date_part('year',p_proof_issued_at at time zone 'UTC')<1
     or pg_catalog.date_part('year',p_proof_issued_at at time zone 'UTC')>9999 then
    raise exception 'Reviewer RPC proof timestamp is outside canonical ISO-8601 range';
  end if;
  v_frame:=private.narmada_x_encode_rpc_field('NARMADA_X_DATABASE_RPC_PROOF_V1')
    || private.narmada_x_encode_rpc_field(p_operation)
    || private.narmada_x_encode_rpc_field(p_proof_key_id)
    || private.narmada_x_encode_rpc_field(v_issued);
  foreach v_value in array p_arguments loop
    v_index:=v_index+1;
    v_limit:=v_limits[v_index];
    if v_value is null then raise exception 'Null field in reviewer RPC proof frame'; end if;
    if pg_catalog.octet_length(pg_catalog.convert_to(v_value,'UTF8'))>v_limit then
      raise exception 'Reviewer RPC proof field exceeds its UTF-8 byte limit';
    end if;
    v_frame:=v_frame||private.narmada_x_encode_rpc_field(v_value);
  end loop;
  return v_frame;
end;
$$;
revoke all on function private.narmada_x_build_rpc_proof_frame(text,text,timestamptz,text[]) from public, anon, authenticated, service_role;
create or replace function private.narmada_x_verify_rpc_proof(
  p_operation text,p_proof_key_id text,p_proof_issued_at timestamptz,
  p_proof_mac text,p_frame bytea,p_proof_event_id uuid
) returns void language plpgsql security invoker set search_path=''
as $$
declare v_secret text; v_key bytea; v_expected bytea; v_supplied bytea; v_diff integer:=0; v_i integer;
        v_now timestamptz:=pg_catalog.clock_timestamp();
begin
  if p_operation not in ('register','rotate','revoke') or p_proof_key_id is null
     or p_proof_issued_at is null or p_proof_mac is null or p_proof_mac !~ '^[0-9a-f]{64}$'
     or p_frame is null or p_proof_event_id is null then raise exception 'Invalid reviewer RPC proof'; end if;
  if p_proof_issued_at < v_now-interval '5 minutes' or p_proof_issued_at > v_now+interval '30 seconds' then
    raise exception 'Reviewer RPC proof is outside allowed time window';
  end if;
  perform 1 from private.narmada_x_rpc_proof_keys k
   where k.key_id=p_proof_key_id and k.status='ACTIVE' and k.valid_from<=v_now and k.valid_until>=v_now
   for share;
  if not found then raise exception 'Reviewer RPC proof key is not active'; end if;
  select k.secret_hex into v_secret from private.narmada_x_rpc_proof_keys k
   where k.key_id=p_proof_key_id and k.status='ACTIVE'
     and k.valid_from<=v_now and k.valid_until>=v_now;
  if v_secret is null or v_secret !~ '^[0-9a-f]{64}$' then raise exception 'Reviewer RPC proof secret unavailable or invalid'; end if;
  v_key:=pg_catalog.decode(v_secret,'hex');
  v_expected:=extensions.hmac(p_frame,v_key,'sha256');
  v_supplied:=pg_catalog.decode(p_proof_mac,'hex');
  for v_i in 0..31 loop
    v_diff:=v_diff | (pg_catalog.get_byte(v_expected,v_i) # pg_catalog.get_byte(v_supplied,v_i));
  end loop;
  if v_diff<>0 then raise exception 'Reviewer RPC proof signature is invalid'; end if;
  insert into private.narmada_x_rpc_proof_uses(proof_event_id,proof_key_id,operation,issued_at)
  values(p_proof_event_id,p_proof_key_id,p_operation,p_proof_issued_at);
exception when unique_violation then raise exception 'Reviewer RPC proof has already been used';
end;
$$;
revoke all on function private.narmada_x_verify_rpc_proof(text,text,timestamptz,text,bytea,uuid) from public, anon, authenticated, service_role;

-- Replace legacy RPC signatures; no state change is accepted without a valid proof.
drop function if exists public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid);
create or replace function public.revoke_narmada_x_reviewer_key(
 p_reviewer_id text,p_key_id text,p_revoked_by text,p_actor_key_id text,p_reason text,p_event_id uuid,
 p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_key public.narmada_x_reviewer_keys%rowtype; v_actor public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or p_key_id is null or length(pg_catalog.btrim(p_key_id))=0
 or p_revoked_by is null or length(pg_catalog.btrim(p_revoked_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500 or p_event_id is null
 or p_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
 then raise exception 'Invalid reviewer key revocation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('revoke',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_revoked_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('revoke',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_revoked_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_revoke_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Revocation actor is not currently authorized'; end if;
 select * into v_key from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_key_id for update;
 if not found then raise exception 'Reviewer key not found'; end if;
 if v_key.status<>'ACTIVE' then raise exception 'Reviewer key is not active'; end if;
 update public.narmada_x_reviewer_keys set status='REVOKED',revoked_at=v_now,revoked_by=pg_catalog.btrim(p_revoked_by),
  revocation_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,p_reviewer_id,p_key_id,'KEY_REVOKED',pg_catalog.btrim(p_revoked_by),pg_catalog.btrim(p_actor_key_id),
  pg_catalog.btrim(p_reason),'ACTIVE','REVOKED',v_now);
 return pg_catalog.jsonb_build_object('status','REVOKED','event_id',p_event_id,'reviewer_id',p_reviewer_id,'key_id',p_key_id,'revoked_at',v_now);
end;
$$;
revoke all on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) to service_role;

-- Remove both historical registration overloads, including the 11-argument
-- capability-delegation RPC introduced by migration 004. Leaving it callable
-- would permit service_role registration without the database HMAC proof.
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid);
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);
create or replace function public.register_narmada_x_reviewer_key(
 p_reviewer_id text,p_key_id text,p_public_key_pem text,p_can_revoke_keys boolean,p_can_register_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_registered_by text,p_actor_key_id text,p_reason text,p_event_id uuid,
 p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_key_id is null or length(pg_catalog.btrim(p_key_id))=0 or length(p_key_id)>120
 or p_public_key_pem is null or length(p_public_key_pem)>4096 or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_registered_by is null or length(pg_catalog.btrim(p_registered_by))=0
 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0 or p_reason is null
 or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500 or p_event_id is null
 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 or p_registration_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key revocation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('revoke',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_revoked_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('revoke',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_revoked_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_revoke_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Revocation actor is not currently authorized'; end if;
 select * into v_key from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_key_id for update;
 if not found then raise exception 'Reviewer key not found'; end if;
 if v_key.status<>'ACTIVE' then raise exception 'Reviewer key is not active'; end if;
 update public.narmada_x_reviewer_keys set status='REVOKED',revoked_at=v_now,revoked_by=pg_catalog.btrim(p_revoked_by),
  revocation_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,p_reviewer_id,p_key_id,'KEY_REVOKED',pg_catalog.btrim(p_revoked_by),pg_catalog.btrim(p_actor_key_id),
  pg_catalog.btrim(p_reason),'ACTIVE','REVOKED',v_now);
 return pg_catalog.jsonb_build_object('status','REVOKED','event_id',p_event_id,'reviewer_id',p_reviewer_id,'key_id',p_key_id,'revoked_at',v_now);
end;
$$;
revoke all on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) to service_role;

-- Remove both historical registration overloads, including the 11-argument
-- capability-delegation RPC introduced by migration 004. Leaving it callable
-- would permit service_role registration without the database HMAC proof.
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid);
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);
create or replace function public.register_narmada_x_reviewer_key(
 p_reviewer_id text,p_key_id text,p_public_key_pem text,p_can_revoke_keys boolean,p_can_register_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_registered_by text,p_actor_key_id text,p_reason text,p_event_id uuid,
 p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_key_id is null or length(pg_catalog.btrim(p_key_id))=0 or length(p_key_id)>120
 or p_public_key_pem is null or length(p_public_key_pem)>4096 or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_registered_by is null or length(pg_catalog.btrim(p_registered_by))=0
 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0 or p_reason is null
 or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500 or p_event_id is null
 or p_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 or p_retirement_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key revocation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('revoke',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_revoked_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('revoke',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_revoked_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_revoke_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Revocation actor is not currently authorized'; end if;
 select * into v_key from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_key_id for update;
 if not found then raise exception 'Reviewer key not found'; end if;
 if v_key.status<>'ACTIVE' then raise exception 'Reviewer key is not active'; end if;
 update public.narmada_x_reviewer_keys set status='REVOKED',revoked_at=v_now,revoked_by=pg_catalog.btrim(p_revoked_by),
  revocation_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,p_reviewer_id,p_key_id,'KEY_REVOKED',pg_catalog.btrim(p_revoked_by),pg_catalog.btrim(p_actor_key_id),
  pg_catalog.btrim(p_reason),'ACTIVE','REVOKED',v_now);
 return pg_catalog.jsonb_build_object('status','REVOKED','event_id',p_event_id,'reviewer_id',p_reviewer_id,'key_id',p_key_id,'revoked_at',v_now);
end;
$$;
revoke all on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) to service_role;

-- Remove both historical registration overloads, including the 11-argument
-- capability-delegation RPC introduced by migration 004. Leaving it callable
-- would permit service_role registration without the database HMAC proof.
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid);
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);
create or replace function public.register_narmada_x_reviewer_key(
 p_reviewer_id text,p_key_id text,p_public_key_pem text,p_can_revoke_keys boolean,p_can_register_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_registered_by text,p_actor_key_id text,p_reason text,p_event_id uuid,
 p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_key_id is null or length(pg_catalog.btrim(p_key_id))=0 or length(p_key_id)>120
 or p_public_key_pem is null or length(p_public_key_pem)>4096 or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_registered_by is null or length(pg_catalog.btrim(p_registered_by))=0
 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0 or p_reason is null
 or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500 or p_event_id is null
 or p_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key revocation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('revoke',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_revoked_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('revoke',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_revoked_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_revoke_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Revocation actor is not currently authorized'; end if;
 select * into v_key from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_key_id for update;
 if not found then raise exception 'Reviewer key not found'; end if;
 if v_key.status<>'ACTIVE' then raise exception 'Reviewer key is not active'; end if;
 update public.narmada_x_reviewer_keys set status='REVOKED',revoked_at=v_now,revoked_by=pg_catalog.btrim(p_revoked_by),
  revocation_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,p_reviewer_id,p_key_id,'KEY_REVOKED',pg_catalog.btrim(p_revoked_by),pg_catalog.btrim(p_actor_key_id),
  pg_catalog.btrim(p_reason),'ACTIVE','REVOKED',v_now);
 return pg_catalog.jsonb_build_object('status','REVOKED','event_id',p_event_id,'reviewer_id',p_reviewer_id,'key_id',p_key_id,'revoked_at',v_now);
end;
$$;
revoke all on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.revoke_narmada_x_reviewer_key(text,text,text,text,text,uuid,text,timestamptz,text) to service_role;

-- Remove both historical registration overloads, including the 11-argument
-- capability-delegation RPC introduced by migration 004. Leaving it callable
-- would permit service_role registration without the database HMAC proof.
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid);
drop function if exists public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid);
create or replace function public.register_narmada_x_reviewer_key(
 p_reviewer_id text,p_key_id text,p_public_key_pem text,p_can_revoke_keys boolean,p_can_register_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_registered_by text,p_actor_key_id text,p_reason text,p_event_id uuid,
 p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_key_id is null or length(pg_catalog.btrim(p_key_id))=0 or length(p_key_id)>120
 or p_public_key_pem is null or length(p_public_key_pem)>4096 or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_registered_by is null or length(pg_catalog.btrim(p_registered_by))=0
 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0 or p_reason is null
 or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500 or p_event_id is null
 or p_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;

 then raise exception 'Invalid reviewer key registration request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('register',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_key_id,p_public_key_pem,p_can_revoke_keys::text,p_can_register_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_registered_by,p_actor_key_id,p_reason,p_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('register',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_registered_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Registration actor is not currently authorized'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),p_public_key_pem,coalesce(p_can_revoke_keys,false),
  coalesce(p_can_register_keys,false),'ACTIVE',p_valid_from,p_valid_until,v_now);
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values(p_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_registered_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now);
 return pg_catalog.jsonb_build_object('status','REGISTERED','event_id',p_event_id,'reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'key_id',pg_catalog.btrim(p_key_id),'valid_from',p_valid_from,'valid_until',p_valid_until,
  'can_revoke_keys',coalesce(p_can_revoke_keys,false),'can_register_keys',coalesce(p_can_register_keys,false));
end;
$$;
revoke all on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text,text,text,boolean,boolean,timestamptz,timestamptz,text,text,text,uuid,text,timestamptz,text) to service_role;

drop function if exists public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid);
create or replace function public.rotate_narmada_x_reviewer_key(
 p_reviewer_id text,p_old_key_id text,p_new_key_id text,p_new_public_key_pem text,p_can_revoke_keys boolean,
 p_valid_from timestamptz,p_valid_until timestamptz,p_rotated_by text,p_actor_key_id text,p_reason text,
 p_registration_event_id uuid,p_retirement_event_id uuid,p_proof_key_id text,p_proof_issued_at timestamptz,p_proof_mac text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor public.narmada_x_reviewer_keys%rowtype; v_old public.narmada_x_reviewer_keys%rowtype;
        v_now timestamptz:=pg_catalog.now(); v_frame bytea;
begin
 if p_reviewer_id is null or length(pg_catalog.btrim(p_reviewer_id))=0 or length(p_reviewer_id)>120
 or p_old_key_id is null or length(pg_catalog.btrim(p_old_key_id))=0 or length(p_old_key_id)>120
 or p_new_key_id is null or length(pg_catalog.btrim(p_new_key_id))=0 or length(p_new_key_id)>120
 or pg_catalog.btrim(p_old_key_id)=pg_catalog.btrim(p_new_key_id) or p_new_public_key_pem is null
 or length(p_new_public_key_pem)>4096 or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
 or pg_catalog.strpos(p_new_public_key_pem,'PRIVATE KEY')>0 or p_valid_from is null or p_valid_until is null
 or p_valid_from>=p_valid_until or p_valid_from>v_now or p_valid_until<=v_now
 or not pg_catalog.isfinite(p_valid_from) or not pg_catalog.isfinite(p_valid_until)
 or pg_catalog.date_trunc('milliseconds',p_valid_from)<>p_valid_from or pg_catalog.date_trunc('milliseconds',p_valid_until)<>p_valid_until
 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_from at time zone 'UTC')>9999
 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')<1 or pg_catalog.date_part('year',p_valid_until at time zone 'UTC')>9999 or p_rotated_by is null
 or length(pg_catalog.btrim(p_rotated_by))=0 or p_actor_key_id is null or length(pg_catalog.btrim(p_actor_key_id))=0
 or p_reason is null or length(pg_catalog.btrim(p_reason))=0 or length(p_reason)>500
 or p_registration_event_id is null or p_retirement_event_id is null or p_registration_event_id=p_retirement_event_id
 then raise exception 'Invalid reviewer key rotation request'; end if;
 v_frame:=private.narmada_x_build_rpc_proof_frame('rotate',p_proof_key_id,p_proof_issued_at,
  array[p_reviewer_id,p_old_key_id,p_new_key_id,p_new_public_key_pem,p_can_revoke_keys::text,
   pg_catalog.to_char(p_valid_from at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   pg_catalog.to_char(p_valid_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   p_rotated_by,p_actor_key_id,p_reason,p_registration_event_id::text,p_retirement_event_id::text]);
 perform private.narmada_x_verify_rpc_proof('rotate',p_proof_key_id,p_proof_issued_at,p_proof_mac,v_frame,p_registration_event_id);
 select * into v_actor from public.narmada_x_reviewer_keys where reviewer_id=p_rotated_by and key_id=p_actor_key_id for share;
 if not found or v_actor.status<>'ACTIVE' or v_actor.can_register_keys is not true or v_now<v_actor.valid_from or v_now>v_actor.valid_until
 then raise exception 'Rotation actor is not currently authorized'; end if;
 select * into v_old from public.narmada_x_reviewer_keys where reviewer_id=p_reviewer_id and key_id=p_old_key_id for update;
 if not found or v_old.status<>'ACTIVE' or v_now<v_old.valid_from or v_now>v_old.valid_until
 then raise exception 'Old reviewer key is not currently active'; end if;
 if p_can_revoke_keys is distinct from v_old.can_revoke_keys then
  raise exception 'Key rotation cannot change reviewer capabilities'; end if;
 insert into public.narmada_x_reviewer_keys(reviewer_id,key_id,public_key_pem,can_revoke_keys,can_register_keys,status,valid_from,valid_until,created_at)
 values(pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),p_new_public_key_pem,v_old.can_revoke_keys,
  v_old.can_register_keys,'ACTIVE',p_valid_from,p_valid_until,v_now);
 update public.narmada_x_reviewer_keys set status='RETIRED',retired_at=v_now,retired_by=pg_catalog.btrim(p_rotated_by),
  retirement_reason=pg_catalog.btrim(p_reason) where reviewer_id=p_reviewer_id and key_id=p_old_key_id;
 insert into public.narmada_x_reviewer_key_events(event_id,reviewer_id,key_id,event_type,actor_id,actor_key_id,reason,previous_status,new_status,created_at)
 values
 (p_registration_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_new_key_id),'KEY_REGISTERED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ABSENT','ACTIVE',v_now),
 (p_retirement_event_id,pg_catalog.btrim(p_reviewer_id),pg_catalog.btrim(p_old_key_id),'KEY_RETIRED',pg_catalog.btrim(p_rotated_by),
  pg_catalog.btrim(p_actor_key_id),pg_catalog.btrim(p_reason),'ACTIVE','RETIRED',v_now);
 return pg_catalog.jsonb_build_object('status','ROTATED','reviewer_id',pg_catalog.btrim(p_reviewer_id),
  'old_key_id',pg_catalog.btrim(p_old_key_id),'new_key_id',pg_catalog.btrim(p_new_key_id),
  'registration_event_id',p_registration_event_id,'retirement_event_id',p_retirement_event_id);
end;
$$;
revoke all on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rotate_narmada_x_reviewer_key(text,text,text,text,boolean,timestamptz,timestamptz,text,text,text,uuid,uuid,text,timestamptz,text) to service_role;
