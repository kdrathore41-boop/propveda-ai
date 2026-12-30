-- Durable checkpoint for one-time import from legacy local JSON storage.
-- This migration only defines the table; apply it separately during the
-- approved database migration window.
create table if not exists public.legacy_import_state (
  source text primary key,
  completed_at timestamptz not null default now()
);

alter table public.legacy_import_state enable row level security;
revoke all on public.legacy_import_state from anon, authenticated;
grant select, insert on public.legacy_import_state to service_role;
