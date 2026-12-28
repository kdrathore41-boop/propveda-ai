-- Durable Ed25519 reviewer-key lifecycle.
-- Revocation and its immutable event are committed atomically by one RPC transaction.

create table if not exists public.narmada_x_reviewer_keys (
  reviewer_id text not null check (length(reviewer_id) between 1 and 120),
  key_id text not null check (length(key_id) between 1 and 120),
  public_key_pem text not null,
  can_revoke_keys boolean not null default false,
  status text not null check (status in ('ACTIVE', 'REVOKED', 'RETIRED')),
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text,
  revocation_reason text,
  retired_at timestamptz,
  retired_by text,
  retirement_reason text,
  primary key (reviewer_id, key_id),
  check (valid_from < valid_until),
  check (
    (status = 'ACTIVE' and revoked_at is null and revoked_by is null and revocation_reason is null
      and retired_at is null and retired_by is null and retirement_reason is null)
    or
    (status = 'REVOKED' and revoked_at is not null and revoked_by is not null and revocation_reason is not null
      and retired_at is null and retired_by is null and retirement_reason is null)
    or
    (status = 'RETIRED' and retired_at is not null and retired_by is not null and retirement_reason is not null
      and revoked_at is null and revoked_by is null and revocation_reason is null)
  )
);

create table if not exists public.narmada_x_reviewer_key_events (
  event_id uuid primary key,
  reviewer_id text not null,
  key_id text not null,
  event_type text not null check (event_type in ('KEY_REVOKED')),
  actor_id text not null,
  actor_key_id text not null,
  reason text not null,
  previous_status text not null,
  new_status text not null,
  created_at timestamptz not null default now()
);

alter table public.narmada_x_reviewer_keys enable row level security;
alter table public.narmada_x_reviewer_key_events enable row level security;

revoke all on public.narmada_x_reviewer_keys from anon, authenticated;
revoke all on public.narmada_x_reviewer_key_events from anon, authenticated;
revoke all on public.narmada_x_reviewer_keys from service_role;
revoke all on public.narmada_x_reviewer_key_events from service_role;
grant select on public.narmada_x_reviewer_keys to service_role;

create or replace function public.prevent_narmada_x_reviewer_key_event_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Reviewer key lifecycle events are append-only';
end;
$$;

drop trigger if exists narmada_x_reviewer_key_events_no_mutation on public.narmada_x_reviewer_key_events;
create trigger narmada_x_reviewer_key_events_no_mutation
before update or delete on public.narmada_x_reviewer_key_events
for each row execute function public.prevent_narmada_x_reviewer_key_event_mutation();

drop function if exists public.revoke_narmada_x_reviewer_key(text, text, text, text, uuid);

create or replace function public.revoke_narmada_x_reviewer_key(
  p_reviewer_id text,
  p_key_id text,
  p_revoked_by text,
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
  v_key public.narmada_x_reviewer_keys%rowtype;
  v_actor public.narmada_x_reviewer_keys%rowtype;
  v_now timestamptz := now();
begin
  if p_reviewer_id is null or length(trim(p_reviewer_id)) = 0
     or p_key_id is null or length(trim(p_key_id)) = 0
     or p_revoked_by is null or length(trim(p_revoked_by)) = 0
     or p_actor_key_id is null or length(trim(p_actor_key_id)) = 0
     or p_reason is null or length(trim(p_reason)) = 0
     or length(p_reason) > 500 or p_event_id is null then
    raise exception 'Invalid reviewer key revocation request';
  end if;

  select * into v_actor
  from public.narmada_x_reviewer_keys
  where reviewer_id = p_revoked_by and key_id = p_actor_key_id
  for share;

  if not found or v_actor.status <> 'ACTIVE' or v_actor.can_revoke_keys is not true
     or v_now < v_actor.valid_from or v_now > v_actor.valid_until then
    raise exception 'Revocation actor is not currently authorized';
  end if;

  select * into v_key
  from public.narmada_x_reviewer_keys
  where reviewer_id = p_reviewer_id and key_id = p_key_id
  for update;

  if not found then raise exception 'Reviewer key not found'; end if;
  if v_key.status <> 'ACTIVE' then raise exception 'Reviewer key is not active'; end if;

  update public.narmada_x_reviewer_keys
  set status = 'REVOKED', revoked_at = v_now,
      revoked_by = trim(p_revoked_by), revocation_reason = trim(p_reason)
  where reviewer_id = p_reviewer_id and key_id = p_key_id;

  insert into public.narmada_x_reviewer_key_events (
    event_id, reviewer_id, key_id, event_type, actor_id, actor_key_id, reason,
    previous_status, new_status, created_at
  ) values (
    p_event_id, p_reviewer_id, p_key_id, 'KEY_REVOKED', trim(p_revoked_by),
    trim(p_actor_key_id), trim(p_reason), 'ACTIVE', 'REVOKED', v_now
  );

  return jsonb_build_object(
    'status', 'REVOKED', 'event_id', p_event_id,
    'reviewer_id', p_reviewer_id, 'key_id', p_key_id,
    'revoked_at', v_now
  );
end;
$$;

revoke all on function public.revoke_narmada_x_reviewer_key(text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.revoke_narmada_x_reviewer_key(text, text, text, text, text, uuid) to service_role;
