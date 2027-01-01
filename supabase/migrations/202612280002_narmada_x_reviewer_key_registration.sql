-- Add signed reviewer-key registration after the initial lifecycle schema.
-- The signed API verifies the Ed25519 envelope; this SECURITY DEFINER RPC
-- independently re-checks current registrar authority and commits key + event atomically.

alter table public.narmada_x_reviewer_keys
  add column if not exists can_register_keys boolean not null default false;

alter table public.narmada_x_reviewer_key_events
  drop constraint if exists narmada_x_reviewer_key_events_event_type_check;

alter table public.narmada_x_reviewer_key_events
  add constraint narmada_x_reviewer_key_events_event_type_check
  check (event_type in ('KEY_REVOKED', 'KEY_REGISTERED'));

create or replace function public.register_narmada_x_reviewer_key(
  p_reviewer_id text,
  p_key_id text,
  p_public_key_pem text,
  p_can_revoke_keys boolean,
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
  v_now timestamptz := now();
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
    trim(p_reviewer_id), trim(p_key_id), p_public_key_pem, coalesce(p_can_revoke_keys, false),
    false, 'ACTIVE', p_valid_from, p_valid_until, v_now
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
    'valid_from', p_valid_from, 'valid_until', p_valid_until
  );
end;
$$;

revoke all on function public.register_narmada_x_reviewer_key(text, text, text, boolean, timestamptz, timestamptz, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.register_narmada_x_reviewer_key(text, text, text, boolean, timestamptz, timestamptz, text, text, text, uuid) to service_role;
