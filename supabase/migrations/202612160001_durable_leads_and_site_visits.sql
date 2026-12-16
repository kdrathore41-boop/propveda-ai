-- PropVeda AI durable lead + site visit storage (Supabase/Postgres)
-- Run in the Supabase SQL Editor for the PropVeda AI project.
-- Keep the service-role key server-side only; never expose it in frontend code.

create table if not exists public.lead_submissions (
  lead_id text primary key,
  payload jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists lead_submissions_created_at_idx
  on public.lead_submissions (created_at desc);

create table if not exists public.site_visits (
  visit_id text primary key,
  lead_id text not null references public.lead_submissions (lead_id) on delete restrict,
  project text not null check (project in ('BARELA', 'KATANGI')),
  scheduled_at timestamptz not null,
  status text not null check (status in ('SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
  previous_lead_status text not null,
  assigned_to text not null default '',
  notes text not null default '',
  feedback text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists site_visits_lead_scheduled_idx
  on public.site_visits (lead_id, scheduled_at);

create index if not exists site_visits_active_lead_idx
  on public.site_visits (lead_id, status)
  where status in ('SCHEDULED', 'CONFIRMED');

-- No anon/authenticated policies are created. Backend access must use a
-- server-side SUPABASE_SERVICE_ROLE_KEY stored as a Render secret.
alter table public.lead_submissions enable row level security;
alter table public.site_visits enable row level security;
