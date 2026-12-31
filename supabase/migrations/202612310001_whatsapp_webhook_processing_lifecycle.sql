-- Durable processing lifecycle for already-deduplicated WhatsApp webhook events.
-- Existing historical events are marked PROCESSED to prevent accidental replay.
alter table public.whatsapp_webhook_events
  add column if not exists processing_status text not null default 'PROCESSED'
    check (processing_status in ('PENDING','PROCESSING','PROCESSED','RETRYABLE_FAILED','DEAD_LETTER')),
  add column if not exists processing_attempts integer not null default 0
    check (processing_attempts >= 0),
  add column if not exists processing_lease_expires_at timestamptz,
  add column if not exists processed_at timestamptz,
  add column if not exists processing_last_error text,
  add column if not exists processing_claim_token uuid;

-- Existing rows predate the processing worker; preserve them as historical, already handled events.
-- New webhook inserts must enter the durable queue.
alter table public.whatsapp_webhook_events
  alter column processing_status set default 'PENDING';

create index if not exists whatsapp_webhook_events_pending_idx
  on public.whatsapp_webhook_events (received_at, dedupe_key)
  where processing_status in ('PENDING','RETRYABLE_FAILED','PROCESSING');

create index if not exists whatsapp_webhook_events_sender_order_idx
  on public.whatsapp_webhook_events (sender_id, received_at, dedupe_key)
  where sender_id is not null
    and processing_status in ('PENDING','RETRYABLE_FAILED','PROCESSING');

-- Only the trusted backend worker may claim events. Expired leases are reclaimable.
create or replace function public.claim_whatsapp_webhook_events(
  p_limit integer default 20,
  p_lease_seconds integer default 90
)
returns setof public.whatsapp_webhook_events
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  return query
  with candidates as (
    select e.dedupe_key
    from public.whatsapp_webhook_events e
    where (
      e.processing_status in ('PENDING','RETRYABLE_FAILED')
      or (e.processing_status = 'PROCESSING'
          and e.processing_lease_expires_at < pg_catalog.now())
    )
      -- Preserve per-sender message order across concurrent webhook requests.
      -- A later message cannot be claimed while an earlier message for that
      -- sender remains pending, processing, or retryable.
      and (
        e.sender_id is null
        or not exists (
          select 1
          from public.whatsapp_webhook_events earlier
          where earlier.sender_id = e.sender_id
            and (earlier.received_at, earlier.dedupe_key) < (e.received_at, e.dedupe_key)
            and earlier.processing_status in ('PENDING','PROCESSING','RETRYABLE_FAILED')
        )
      )
    order by e.received_at, e.dedupe_key
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 20), 100))
  )
  update public.whatsapp_webhook_events e
     set processing_status = 'PROCESSING',
         processing_attempts = e.processing_attempts + 1,
         processing_lease_expires_at = pg_catalog.now()
           + pg_catalog.make_interval(secs => greatest(15, least(coalesce(p_lease_seconds, 90), 900))),
         processing_claim_token = pg_catalog.gen_random_uuid(),
         processing_last_error = null
    from candidates c
   where e.dedupe_key = c.dedupe_key
  returning e.*;
end;
$$;

create or replace function public.finish_whatsapp_webhook_event(
  p_dedupe_key text,
  p_claim_token uuid,
  p_success boolean,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  changed integer;
begin
  update public.whatsapp_webhook_events
     set processing_status = case
           when coalesce(p_success, false) then 'PROCESSED'
           when processing_attempts >= 10 then 'DEAD_LETTER'
           else 'RETRYABLE_FAILED'
         end,
         processing_lease_expires_at = null,
         processing_claim_token = null,
         processed_at = case when coalesce(p_success, false) then pg_catalog.now() else null end,
         processing_last_error = case when coalesce(p_success, false) then null
                                      else left(coalesce(p_error, 'processing failed'), 1000) end
   where dedupe_key = p_dedupe_key
     and processing_status = 'PROCESSING'
     and processing_claim_token = p_claim_token;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke all on function public.claim_whatsapp_webhook_events(integer, integer) from public, anon, authenticated;
revoke all on function public.finish_whatsapp_webhook_event(text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_webhook_events(integer, integer) to service_role;
grant execute on function public.finish_whatsapp_webhook_event(text, uuid, boolean, text) to service_role;
