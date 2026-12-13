-- Santa hat: initial schema. Only the service role touches these tables:
-- RLS is enabled on every table and there are deliberately no policies.

create table public.pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  owner_token_hash text not null,
  device_id text not null,
  name text not null,
  avatar_key text not null,
  analysis jsonb not null,
  palette jsonb not null,
  anchor jsonb not null,
  worn jsonb,
  locale text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.hats (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ai', 'kit')),
  source text not null check (source in ('avatar', 'word', 'preset')),
  source_hash text not null,
  device_id text not null,
  spec jsonb not null,
  image_key text,
  image jsonb,
  status text not null check (status in ('pending', 'ready', 'failed', 'blocked')),
  created_at timestamptz not null default now()
);
create index hats_source_hash_idx on public.hats (source_hash);

create table public.gifts (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages (id),
  hat_id uuid not null references public.hats (id),
  giver_name text not null,
  message text not null,
  device_id text not null,
  status text not null default 'visible' check (status in ('visible', 'hidden')),
  created_at timestamptz not null default now(),
  unique (page_id, hat_id)
);
create index gifts_page_created_idx on public.gifts (page_id, created_at);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  hat_id uuid not null references public.hats (id),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  provider text,
  cost_usd numeric not null default 0,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only log: no foreign keys on purpose.
create table public.events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  device_id text,
  ip_hash text,
  page_id text,
  cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);
create index events_kind_created_idx on public.events (kind, created_at);

create table public.reports (
  gift_id uuid not null references public.gifts (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null default now(),
  primary key (gift_id, device_id)
);

alter table public.pages enable row level security;
alter table public.hats enable row level security;
alter table public.gifts enable row level security;
alter table public.jobs enable row level security;
alter table public.events enable row level security;
alter table public.reports enable row level security;

create function public.sum_event_cost(since timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(cost_usd), 0) from public.events where created_at >= since;
$$;

revoke execute on function public.sum_event_cost(timestamptz) from public, anon, authenticated;
grant execute on function public.sum_event_cost(timestamptz) to service_role;
