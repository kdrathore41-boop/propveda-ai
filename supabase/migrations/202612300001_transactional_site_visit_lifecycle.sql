-- Transactional site-visit lifecycle: atomic visit + lead status + durable event.
-- Apply only to the intended staging database after review; this file is not auto-applied.

alter table public.site_visits
  add column if not exists request_key text;

create unique index if not exists site_visits_request_key_uidx
  on public.site_visits (request_key)
  where request_key is not null;

create table if not exists public.site_visit_events (
  event_id text primary key,
  lead_id text not null references public.lead_submissions (lead_id) on delete restrict,
  visit_id text not null references public.site_visits (visit_id) on delete restrict,
  event_type text not null check (event_type in ('SITE_VISIT_SCHEDULED','SITE_VISIT_UPDATED','SITE_VISIT_LEAD_STATUS_RESTORED')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists site_visit_events_lead_created_idx
  on public.site_visit_events (lead_id, created_at desc);

alter table public.site_visit_events enable row level security;
revoke all on public.site_visit_events from anon, authenticated;
grant select, insert on public.site_visit_events to service_role;
grant select, insert, update on public.site_visits to service_role;
grant select, insert, update on public.lead_submissions to service_role;

create or replace function public.manage_site_visit(
  p_action text,
  p_lead_id text,
  p_visit_id text,
  p_visit jsonb,
  p_patch jsonb,
  p_request_key text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_lead_payload jsonb;
  v_lead_status text;
  v_visit public.site_visits%rowtype;
  v_existing public.site_visits%rowtype;
  v_previous_status text;
  v_has_active boolean;
  v_status text;
  v_event_type text;
  v_event_id text;
begin
  if p_action is null or p_action not in ('SCHEDULE','UPDATE','SET_LEAD_STATUS') then
    raise exception 'Unsupported site visit action' using errcode = '22023';
  end if;

  select payload into v_lead_payload
  from public.lead_submissions
  where lead_id = p_lead_id
  for update;

  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  v_lead_status := coalesce(v_lead_payload->>'status', 'NEW');

  if p_action = 'SCHEDULE' then
    if nullif(p_request_key, '') is null or nullif(p_visit->>'visitId', '') is null then
      raise exception 'Idempotency key and visit ID are required' using errcode = '22023';
    end if;

    select * into v_existing from public.site_visits
    where request_key = p_request_key
    limit 1;
    if found then
      if v_existing.lead_id <> p_lead_id then
        raise exception 'Idempotency key already belongs to another lead' using errcode = '23505';
      end if;
      return jsonb_build_object('duplicate', true, 'visit', jsonb_build_object(
        'visitId',v_existing.visit_id,'leadId',v_existing.lead_id,'project',v_existing.project,
        'scheduledAt',v_existing.scheduled_at,'status',v_existing.status,
        'previousLeadStatus',v_existing.previous_lead_status,'assignedTo',v_existing.assigned_to,
        'notes',v_existing.notes,'feedback',v_existing.feedback,'createdAt',v_existing.created_at,
        'updatedAt',v_existing.updated_at));
    end if;

    select previous_lead_status into v_previous_status
    from public.site_visits
    where lead_id = p_lead_id and status in ('SCHEDULED','CONFIRMED')
    order by scheduled_at asc
    limit 1;

    v_previous_status := coalesce(v_previous_status,
      case when v_lead_status = 'VISIT_SCHEDULED' then 'QUALIFIED' else v_lead_status end);

    insert into public.site_visits (
      visit_id, lead_id, project, scheduled_at, status, previous_lead_status,
      assigned_to, notes, feedback, created_at, updated_at, request_key
    ) values (
      p_visit->>'visitId', p_lead_id, p_visit->>'project',
      (p_visit->>'scheduledAt')::timestamptz, 'SCHEDULED', v_previous_status,
      coalesce(p_visit->>'assignedTo',''), coalesce(p_visit->>'notes',''), '',
      (p_visit->>'createdAt')::timestamptz, (p_visit->>'updatedAt')::timestamptz, p_request_key
    ) returning * into v_visit;

    update public.lead_submissions
    set payload = jsonb_set(jsonb_set(v_lead_payload, '{status}', to_jsonb('VISIT_SCHEDULED'::text), true),
                            '{updatedAt}', to_jsonb(p_visit->>'updatedAt'), true),
        updated_at = (p_visit->>'updatedAt')::timestamptz
    where lead_id = p_lead_id;

    v_event_type := 'SITE_VISIT_SCHEDULED';
    v_event_id := 'sve_' || v_visit.visit_id;
    insert into public.site_visit_events(event_id,lead_id,visit_id,event_type,payload,created_at)
    values (v_event_id,p_lead_id,v_visit.visit_id,v_event_type,
      jsonb_build_object('project',v_visit.project,'scheduledAt',v_visit.scheduled_at,'requestKey',p_request_key),
      v_visit.created_at);

  elsif p_action = 'UPDATE' then
    select * into v_visit from public.site_visits
    where visit_id = p_visit_id and lead_id = p_lead_id
    for update;
    if not found then
      raise exception 'Site visit not found' using errcode = 'P0002';
    end if;

    v_status := coalesce(nullif(upper(p_patch->>'status'), ''), v_visit.status);
    if v_status not in ('SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW') then
      raise exception 'Invalid site visit status' using errcode = '22023';
    end if;
    if v_visit.status in ('COMPLETED','CANCELLED','NO_SHOW') and v_status in ('SCHEDULED','CONFIRMED') then
      raise exception 'A closed site visit cannot be reopened. Schedule a new visit instead.' using errcode = '23514';
    end if;

    update public.site_visits
    set status = v_status,
        feedback = case when p_patch ? 'feedback' then left(regexp_replace(coalesce(p_patch->>'feedback',''), '[[:space:]]+', ' ', 'g'),1000) else feedback end,
        assigned_to = case when p_patch ? 'assignedTo' then left(regexp_replace(coalesce(p_patch->>'assignedTo',''), '[[:space:]]+', ' ', 'g'),80) else assigned_to end,
        notes = case when p_patch ? 'notes' then left(regexp_replace(coalesce(p_patch->>'notes',''), '[[:space:]]+', ' ', 'g'),500) else notes end,
        updated_at = now()
    where visit_id = p_visit_id
    returning * into v_visit;

    if v_visit.status in ('COMPLETED','CANCELLED','NO_SHOW') then
      select exists(
        select 1 from public.site_visits
        where lead_id = p_lead_id and status in ('SCHEDULED','CONFIRMED')
      ) into v_has_active;

      if not v_has_active and v_lead_status = 'VISIT_SCHEDULED' then
        v_previous_status := case when v_visit.previous_lead_status in
          ('NEW','CONTACTED','QUALIFIED','CLOSED_WON','CLOSED_LOST','NURTURE')
          then v_visit.previous_lead_status else 'QUALIFIED' end;

        update public.lead_submissions
        set payload = jsonb_set(jsonb_set(v_lead_payload, '{status}', to_jsonb(v_previous_status), true),
                                '{updatedAt}', to_jsonb(v_visit.updated_at), true),
            updated_at = v_visit.updated_at
        where lead_id = p_lead_id;

        insert into public.site_visit_events(event_id,lead_id,visit_id,event_type,payload,created_at)
        values ('sve_restore_' || v_visit.visit_id,p_lead_id,v_visit.visit_id,
          'SITE_VISIT_LEAD_STATUS_RESTORED',jsonb_build_object('status',v_previous_status),v_visit.updated_at);
      end if;
    end if;

    v_event_type := 'SITE_VISIT_UPDATED';
    v_event_id := 'sve_update_' || pg_catalog.gen_random_uuid()::text;
    insert into public.site_visit_events(event_id,lead_id,visit_id,event_type,payload,created_at)
    values (v_event_id,p_lead_id,v_visit.visit_id,v_event_type,
      jsonb_build_object('status',v_visit.status),v_visit.updated_at);

  else
    if coalesce(p_patch->>'status','') not in ('NEW','CONTACTED','QUALIFIED','CLOSED_WON','CLOSED_LOST','NURTURE') then
      raise exception 'Invalid lead status' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.site_visits
      where lead_id = p_lead_id and status in ('SCHEDULED','CONFIRMED')
    ) then
      raise exception 'Active site visits prevent independent lead status changes' using errcode = '23514';
    end if;
    update public.lead_submissions
    set payload = jsonb_set(jsonb_set(v_lead_payload, '{status}', to_jsonb(p_patch->>'status'), true),
                            '{updatedAt}', to_jsonb(p_patch->>'updatedAt'), true),
        updated_at = (p_patch->>'updatedAt')::timestamptz
    where lead_id = p_lead_id;
    return jsonb_build_object('leadId',p_lead_id,'status',p_patch->>'status','updatedAt',p_patch->>'updatedAt');
  end if;

  return jsonb_build_object('duplicate', false, 'visit', jsonb_build_object(
    'visitId',v_visit.visit_id,'leadId',v_visit.lead_id,'project',v_visit.project,
    'scheduledAt',v_visit.scheduled_at,'status',v_visit.status,
    'previousLeadStatus',v_visit.previous_lead_status,'assignedTo',v_visit.assigned_to,
    'notes',v_visit.notes,'feedback',v_visit.feedback,'createdAt',v_visit.created_at,
    'updatedAt',v_visit.updated_at));
end;
$function$;

revoke all on function public.manage_site_visit(text,text,text,jsonb,jsonb,text) from public, anon, authenticated;
grant execute on function public.manage_site_visit(text,text,text,jsonb,jsonb,text) to service_role;
