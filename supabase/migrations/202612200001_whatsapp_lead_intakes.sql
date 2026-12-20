-- Durable, consent-first WhatsApp lead intake state.
-- Raw webhook events remain in whatsapp_webhook_events as the immutable audit trail.
-- Only the server-side service role should read or write this table.
create table if not exists public.whatsapp_lead_intakes (
  sender_id text primary key,
  state text not null default 'AWAITING_CONSENT'
    check (state in (
      'AWAITING_CONSENT',
      'AWAITING_NAME',
      'AWAITING_PURPOSE',
      'AWAITING_BUDGET',
      'AWAITING_LOCATION',
      'AWAITING_PROJECT',
      'AWAITING_TIMELINE',
      'AWAITING_VISIT',
      'COMPLETED',
      'OPTED_OUT'
    )),
  consent_granted_at timestamptz,
  consent_prompt_sent_at timestamptz,
  consent_text text,
  name text,
  purpose text,
  budget_max numeric,
  location text,
  preferred_project text,
  timeline text,
  site_visit text,
  property_types jsonb not null default '["PLOT"]'::jsonb,
  lead_id text,
  lead_persisted boolean not null default false,
  last_message_id text,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists whatsapp_lead_intakes_state_updated_idx
  on public.whatsapp_lead_intakes (state, updated_at desc);

alter table public.whatsapp_lead_intakes enable row level security;
-- Deliberately no anon/authenticated policies: backend service-role access only.
