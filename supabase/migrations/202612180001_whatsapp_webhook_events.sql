-- Durable WhatsApp Cloud API webhook event storage.
-- Backend writes with the server-side Supabase service-role key only.
create table if not exists public.whatsapp_webhook_events (
  dedupe_key text primary key,
  event_type text not null check (event_type in ('INBOUND_MESSAGE', 'MESSAGE_STATUS')),
  waba_id text,
  phone_number_id text,
  sender_id text,
  recipient_id text,
  message_id text,
  message_status text,
  event_timestamp timestamptz,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

create index if not exists whatsapp_webhook_events_received_at_idx
  on public.whatsapp_webhook_events (received_at desc);

create index if not exists whatsapp_webhook_events_sender_idx
  on public.whatsapp_webhook_events (sender_id, received_at desc)
  where sender_id is not null;

create index if not exists whatsapp_webhook_events_message_id_idx
  on public.whatsapp_webhook_events (message_id)
  where message_id is not null;

alter table public.whatsapp_webhook_events enable row level security;
