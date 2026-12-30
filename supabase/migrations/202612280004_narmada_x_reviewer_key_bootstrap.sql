-- One-time, SQL-operator-only trust bootstrap plus explicit registrar delegation.
-- Run bootstrap RPC manually in Supabase SQL Editor after securely generating an Ed25519
-- keypair on the reviewer's own device. The private key must never be sent to the API/DB.

alter table public.narmada_x_reviewer_key_events
  drop constraint if exists narmada_x_reviewer_key_events_event_type_check;
alter table public.narmada_x_reviewer_key_events
  add constraint narmada_x_reviewer_key_events_event_type_check
  check (event_type in ('KEY_REVOKED', 'KEY_REGISTERED', 'KEY_RETIRED', 'KEY_BOOTSTRAPPED'));

-- Replace registration RPC with explicit, signed capability delegation.
drop function if exists public.register_narmada_x_reviewer_key(
  text, text, text, boolean, timestamptz, timestamptz, text, text, text, uuid
);

create function public.register_narmada_x_reviewer_key(
  p_reviewer_id text,
  p_key_id text,
  p_public_key_pem text,
  p_can_revoke_keys boolean,
  p_can_register_keys boolean,
  p_valid_from timestamptz,
  p_valid_until timestamptz,
  p_registered_by text,
  p_actor_key_id text,
  p_reason text,
  p_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor public.narmada_x_reviewer_keys%rowtype;
  v_now timestamptz;
begin
  if p_reviewer_id is null or length(trim(p_reviewer_id)) = 0 or length(p_reviewer_id) > 120
     or p_key_id is null or length(trim(p_key_id)) = 0 or length(p_key_id) > 120
     or p_public_key_pem is null or length(p_public_key_pem) > 4096
     or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
     or position('PRIVATE KEY' in p_public_key_pem) > 0
     or p_valid_from is null or p_valid_until is null or p_valid_from >= p_valid_until
     or p_valid_until <= v_now
     or p_registered_by is null or length(trim(p_registered_by)) = 0
     or p_actor_key_id is null or length(trim(p_actor_key_id)) = 0
     or p_reason is null or length(trim(p_reason)) = 0 or length(p_reason) > 500
     or p_event_id is null then
    raise exception 'Invalid reviewer key registration request';
  end if;

  select * into v_actor
  from public.narmada_x_reviewer_keys
  where reviewer_id = p_registered_by and key_id = p_actor_key_id
  for share;

  if not found or v_actor.status <> 'ACTIVE' or v_actor.can_register_keys is not true
     or v_now < v_actor.valid_from or v_now > v_actor.valid_until then
    raise exception 'Registration actor is not currently authorized';
  end if;

  insert into public.narmada_x_reviewer_keys (
    reviewer_id, key_id, public_key_pem, can_revoke_keys, can_register_keys,
    status, valid_from, valid_until, created_at
  ) values (
    trim(p_reviewer_id), trim(p_key_id), p_public_key_pem,
    coalesce(p_can_revoke_keys, false), coalesce(p_can_register_keys, false),
    'ACTIVE', p_valid_from, p_valid_until, v_now
  );

  insert into public.narmada_x_reviewer_key_events (
    event_id, reviewer_id, key_id, event_type, actor_id, actor_key_id, reason,
    previous_status, new_status, created_at
  ) values (
    p_event_id, trim(p_reviewer_id), trim(p_key_id), 'KEY_REGISTERED',
    trim(p_registered_by), trim(p_actor_key_id), trim(p_reason), 'ABSENT', 'ACTIVE', v_now
  );

  return jsonb_build_object(
    'status', 'REGISTERED', 'event_id', p_event_id,
    'reviewer_id', trim(p_reviewer_id), 'key_id', trim(p_key_id),
    'valid_from', p_valid_from, 'valid_until', p_valid_until,
    'can_revoke_keys', coalesce(p_can_revoke_keys, false),
    'can_register_keys', coalesce(p_can_register_keys, false)
  );
end;
$$;

revoke all on function public.register_narmada_x_reviewer_key(text, text, text, boolean, boolean, timestamptz, timestamptz, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text, text, text, boolean, boolean, timestamptz, timestamptz, text, text, text, uuid) to service_role;

-- Replace rotation RPC body so a rotation preserves the old key's exact capabilities.
create or replace function public.rotate_narmada_x_reviewer_key(
  p_reviewer_id text,
  p_old_key_id text,
  p_new_key_id text,
  p_new_public_key_pem text,
  p_can_revoke_keys boolean,
  p_valid_from timestamptz,
  p_valid_until timestamptz,
  p_rotated_by text,
  p_actor_key_id text,
  p_reason text,
  p_registration_event_id uuid,
  p_retirement_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor public.narmada_x_reviewer_keys%rowtype;
  v_old public.narmada_x_reviewer_keys%rowtype;
  v_now timestamptz := now();
begin
  if p_reviewer_id is null or length(trim(p_reviewer_id)) = 0 or length(p_reviewer_id) > 120
     or p_old_key_id is null or length(trim(p_old_key_id)) = 0 or length(p_old_key_id) > 120
     or p_new_key_id is null or length(trim(p_new_key_id)) = 0 or length(p_new_key_id) > 120
     or trim(p_old_key_id) = trim(p_new_key_id)
     or p_new_public_key_pem is null or length(p_new_public_key_pem) > 4096
     or p_new_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
     or position('PRIVATE KEY' in p_new_public_key_pem) > 0
     or p_valid_from is null or p_valid_until is null or p_valid_from >= p_valid_until
     
     or p_rotated_by is null or length(trim(p_rotated_by)) = 0
     or p_actor_key_id is null or length(trim(p_actor_key_id)) = 0
     or p_reason is null or length(trim(p_reason)) = 0 or length(p_reason) > 500
     or p_registration_event_id is null or p_retirement_event_id is null
     or p_registration_event_id = p_retirement_event_id then
    raise exception 'Invalid reviewer key rotation request';
  end if;

  select * into v_actor
  from public.narmada_x_reviewer_keys
  where reviewer_id = p_rotated_by and key_id = p_actor_key_id
  for share;

  if not found or v_actor.status <> 'ACTIVE' or v_actor.can_register_keys is not true
     or v_now < v_actor.valid_from or v_now > v_actor.valid_until then
    raise exception 'Rotation actor is not currently authorized';
  end if;

  select * into v_old
  from public.narmada_x_reviewer_keys
  where reviewer_id = p_reviewer_id and key_id = p_old_key_id
  for update;

  if not found or v_old.status <> 'ACTIVE'
     or v_now < v_old.valid_from or v_now > v_old.valid_until then
    raise exception 'Old reviewer key is not currently active';
  end if;

  insert into public.narmada_x_reviewer_keys (
    reviewer_id, key_id, public_key_pem, can_revoke_keys, can_register_keys,
    status, valid_from, valid_until, created_at
  ) values (
    trim(p_reviewer_id), trim(p_new_key_id), p_new_public_key_pem,
    v_old.can_revoke_keys, v_old.can_register_keys, 'ACTIVE', p_valid_from, p_valid_until, v_now
  );

  update public.narmada_x_reviewer_keys
  set status = 'RETIRED', retired_at = v_now,
      retired_by = trim(p_rotated_by), retirement_reason = trim(p_reason)
  where reviewer_id = p_reviewer_id and key_id = p_old_key_id;

  insert into public.narmada_x_reviewer_key_events (
    event_id, reviewer_id, key_id, event_type, actor_id, actor_key_id, reason,
    previous_status, new_status, created_at
  ) values
    (p_registration_event_id, trim(p_reviewer_id), trim(p_new_key_id), 'KEY_REGISTERED',
     trim(p_rotated_by), trim(p_actor_key_id), trim(p_reason), 'ABSENT', 'ACTIVE', v_now),
    (p_retirement_event_id, trim(p_reviewer_id), trim(p_old_key_id), 'KEY_RETIRED',
     trim(p_rotated_by), trim(p_actor_key_id), trim(p_reason), 'ACTIVE', 'RETIRED', v_now);

  return jsonb_build_object(
    'status', 'ROTATED', 'reviewer_id', trim(p_reviewer_id),
    'old_key_id', trim(p_old_key_id), 'new_key_id', trim(p_new_key_id),
    'registration_event_id', p_registration_event_id,
    'retirement_event_id', p_retirement_event_id
  );
end;
$$;

-- SQL-operator-only first-trust bootstrap. No API/service-role execute grant.
create or replace function public.bootstrap_narmada_x_first_reviewer(
  p_reviewer_id text,
  p_key_id text,
  p_public_key_pem text,
  p_valid_from timestamptz,
  p_valid_until timestamptz,
  p_reason text,
  p_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_now timestamptz := now();
begin
  if p_reviewer_id is null or length(trim(p_reviewer_id)) = 0 or length(p_reviewer_id) > 120
     or p_key_id is null or length(trim(p_key_id)) = 0 or length(p_key_id) > 120
     or p_public_key_pem is null or length(p_public_key_pem) > 4096
     or p_public_key_pem not like '-----BEGIN PUBLIC KEY-----%'
     or position('PRIVATE KEY' in p_public_key_pem) > 0
     or p_valid_from is null or p_valid_until is null or p_valid_from >= p_valid_until
     or p_valid_from > v_now or p_valid_until <= v_now
     or p_reason is null or length(trim(p_reason)) = 0 or length(p_reason) > 500
     or p_event_id is null then
    raise exception 'Invalid initial reviewer bootstrap request';
  end if;

  -- Serialize concurrent bootstrap attempts; only one transaction may inspect/consume the empty registry.
  perform pg_advisory_xact_lock(741920281);
  v_now := clock_timestamp();
  if p_valid_from > v_now or p_valid_until <= v_now then
    raise exception 'Initial reviewer validity window has elapsed';
  end if;

  if exists (select 1 from public.narmada_x_reviewer_keys)
     or exists (select 1 from public.narmada_x_reviewer_key_events) then
    raise exception 'Reviewer trust bootstrap has already been consumed';
  end if;

  insert into public.narmada_x_reviewer_keys (
    reviewer_id, key_id, public_key_pem, can_revoke_keys, can_register_keys,
    status, valid_from, valid_until, created_at
  ) values (
    trim(p_reviewer_id), trim(p_key_id), p_public_key_pem, true, true,
    'ACTIVE', p_valid_from, p_valid_until, v_now
  );

  insert into public.narmada_x_reviewer_key_events (
    event_id, reviewer_id, key_id, event_type, actor_id, actor_key_id, reason,
    previous_status, new_status, created_at
  ) values (
    p_event_id, trim(p_reviewer_id), trim(p_key_id), 'KEY_BOOTSTRAPPED',
    'SYSTEM_BOOTSTRAP', 'SYSTEM_BOOTSTRAP', trim(p_reason), 'ABSENT', 'ACTIVE', v_now
  );

  return jsonb_build_object('status', 'BOOTSTRAPPED', 'event_id', p_event_id,
    'reviewer_id', trim(p_reviewer_id), 'key_id', trim(p_key_id));
end;
$$;

revoke all on function public.bootstrap_narmada_x_first_reviewer(text, text, text, timestamptz, timestamptz, text, uuid) from public, anon, authenticated, service_role;
