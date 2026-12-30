-- Narmada X durable core collection storage foundation.
-- This migration creates the transactional storage boundary only. The API
-- cutover and legacy-data reconciliation are separate, tested work packages.
-- Do not run against production until the migration plan and backup are approved.

create table if not exists public.narmada_x_collection_state (
  collection_name text primary key,
  records jsonb not null default '[]'::jsonb,
  version bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  constraint narmada_x_collection_state_records_array check (jsonb_typeof(records) = 'array'),
  constraint narmada_x_collection_state_collection_name check (collection_name in (
    'properties', 'evidence', 'audit', 'documents', 'gis', 'users',
    'user_property_interest', 'reports', 'actions', 'timeline',
    'snapshots', 'provenance', 'consultations', 'verification_cases',
    'crm_events', 'consents', 'buyers', 'buyer_activity',
    'lead_submissions', 'site_visits'
  ))
);

insert into public.narmada_x_collection_state (collection_name) values
  ('properties'), ('evidence'), ('audit'), ('documents'), ('gis'), ('users'),
  ('user_property_interest'), ('reports'), ('actions'), ('timeline'),
  ('snapshots'), ('provenance'), ('consultations'), ('verification_cases'),
  ('crm_events'), ('consents'), ('buyers'), ('buyer_activity'),
  ('lead_submissions'), ('site_visits')
on conflict (collection_name) do nothing;

alter table public.narmada_x_collection_state enable row level security;
revoke all on public.narmada_x_collection_state from public, anon, authenticated;
grant select, insert, update on public.narmada_x_collection_state to service_role;

create or replace function public.narmada_x_commit_collections(p_updates jsonb, p_expected_versions jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_item jsonb;
  v_collection text;
  v_expected bigint;
  v_actual bigint;
  v_result jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_updates) is distinct from 'array' or jsonb_array_length(p_updates) = 0 then
    raise exception 'At least one collection update is required.';
  end if;
  if jsonb_typeof(p_expected_versions) is distinct from 'object' then
    raise exception 'Expected collection versions must be an object.';
  end if;
  if (select count(*) from jsonb_array_elements(p_updates)) <>
     (select count(distinct value->>'collection') from jsonb_array_elements(p_updates)) then
    raise exception 'Duplicate collection updates are not allowed.';
  end if;
  for v_item in select value from jsonb_array_elements(p_updates) order by value->>'collection' loop
    v_collection := v_item->>'collection';
    if v_collection is null or v_collection not in (
      'properties', 'evidence', 'audit', 'documents', 'gis', 'users',
      'user_property_interest', 'reports', 'actions', 'timeline',
      'snapshots', 'provenance', 'consultations', 'verification_cases',
      'crm_events', 'consents', 'buyers', 'buyer_activity',
      'lead_submissions', 'site_visits'
    ) then
      raise exception 'Unsupported Narmada X collection: %', coalesce(v_collection, '<null>');
    end if;
    if jsonb_typeof(v_item->'records') is distinct from 'array' then
      raise exception 'Collection records must be a JSON array: %', v_collection;
    end if;
    if not (p_expected_versions ? v_collection)
       or jsonb_typeof(p_expected_versions->v_collection) is distinct from 'number'
       or (p_expected_versions->>v_collection) !~ '^[0-9]+
      raise exception 'A valid expected version is required for collection: %', v_collection;
    end if;
    insert into public.narmada_x_collection_state (collection_name) values (v_collection)
    on conflict (collection_name) do nothing;
  end loop;
  for v_item in select value from jsonb_array_elements(p_updates) order by value->>'collection' loop
    v_collection := v_item->>'collection';
    v_expected := (p_expected_versions->>v_collection)::bigint;
    select version into v_actual from public.narmada_x_collection_state
    where collection_name = v_collection for update;
    if v_actual <> v_expected then
      raise exception 'Collection version conflict for %: expected %, actual %', v_collection, v_expected, v_actual
        using errcode = '40001';
    end if;
  end loop;
  for v_item in select value from jsonb_array_elements(p_updates) order by value->>'collection' loop
    v_collection := v_item->>'collection';
    update public.narmada_x_collection_state
    set records = v_item->'records', version = version + 1, updated_at = now()
    where collection_name = v_collection returning version into v_actual;
    v_result := v_result || jsonb_build_object(v_collection, v_actual);
  end loop;
  return v_result;
end;
$$;

revoke all on function public.narmada_x_commit_collections(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.narmada_x_commit_collections(jsonb, jsonb) to service_role;
 then
      raise exception 'A valid expected version is required for collection: %', v_collection;
    end if;
    insert into public.narmada_x_collection_state (collection_name) values (v_collection)
    on conflict (collection_name) do nothing;
  end loop;
  for v_item in select value from jsonb_array_elements(p_updates) order by value->>'collection' loop
    v_collection := v_item->>'collection';
    v_expected := (p_expected_versions->>v_collection)::bigint;
    select version into v_actual from public.narmada_x_collection_state
    where collection_name = v_collection for update;
    if v_actual <> v_expected then
      raise exception 'Collection version conflict for %: expected %, actual %', v_collection, v_expected, v_actual
        using errcode = '40001';
    end if;
  end loop;
  for v_item in select value from jsonb_array_elements(p_updates) order by value->>'collection' loop
    v_collection := v_item->>'collection';
    update public.narmada_x_collection_state
    set records = v_item->'records', version = version + 1, updated_at = now()
    where collection_name = v_collection returning version into v_actual;
    v_result := v_result || jsonb_build_object(v_collection, v_actual);
  end loop;
  return v_result;
end;
$$;

revoke all on function public.narmada_x_commit_collections(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.narmada_x_commit_collections(jsonb, jsonb) to service_role;
