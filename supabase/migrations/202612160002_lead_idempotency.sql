-- Durable idempotency for public buyer-lead form retries.
-- Run after 202612160001_durable_leads_and_site_visits.sql.
-- Service-role access only; never expose the service-role key in frontend code.

create table if not exists public.lead_idempotency_requests (
  idempotency_key text primary key,
  request_hash text not null,
  status text not null check (status in ('PROCESSING', 'COMPLETED')),
  response jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint lead_idempotency_response_state check (
    (status = 'PROCESSING' and response is null and completed_at is null)
    or (status = 'COMPLETED' and response is not null and completed_at is not null)
  )
);

alter table public.lead_idempotency_requests enable row level security;

grant usage on schema public to service_role;
grant select, insert, update, delete
on table public.lead_idempotency_requests
to service_role;
