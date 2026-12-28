-- Narmada X durable audit trail.
-- Append-only: the application can insert events but cannot read or mutate them.
create table if not exists public.narmada_x_audit_events (
  event_id uuid primary key,
  action text not null check (length(action) between 1 and 120),
  entity_id text not null check (length(entity_id) between 1 and 200),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null
);

alter table public.narmada_x_audit_events enable row level security;
revoke all on table public.narmada_x_audit_events from anon, authenticated;
revoke all on table public.narmada_x_audit_events from service_role;
grant insert on table public.narmada_x_audit_events to service_role;

create or replace function public.prevent_narmada_x_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Narmada X audit events are append-only';
end;
$$;

drop trigger if exists narmada_x_audit_no_update on public.narmada_x_audit_events;
create trigger narmada_x_audit_no_update
before update or delete on public.narmada_x_audit_events
for each row execute function public.prevent_narmada_x_audit_mutation();
