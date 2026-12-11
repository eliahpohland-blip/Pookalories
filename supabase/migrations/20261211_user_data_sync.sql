-- Pookalories account cloud storage.
-- This migration is additive and preserves all existing user_data rows.
-- Each authenticated user can read/write only their own payload.

create table if not exists public.user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  schema_version integer not null default 3,
  updated_at timestamptz not null default now()
);

-- Keep an existing manually-created table compatible without replacing its data.
alter table public.user_data
  add column if not exists payload jsonb;

alter table public.user_data
  add column if not exists schema_version integer not null default 3;

alter table public.user_data
  add column if not exists updated_at timestamptz not null default now();

update public.user_data
set payload = '{}'::jsonb
where payload is null;

alter table public.user_data
  alter column payload set default '{}'::jsonb;

alter table public.user_data
  alter column payload set not null;

alter table public.user_data enable row level security;

drop policy if exists "Pookalories users can read own cloud data" on public.user_data;
create policy "Pookalories users can read own cloud data"
  on public.user_data
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Pookalories users can insert own cloud data" on public.user_data;
create policy "Pookalories users can insert own cloud data"
  on public.user_data
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Pookalories users can update own cloud data" on public.user_data;
create policy "Pookalories users can update own cloud data"
  on public.user_data
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update on public.user_data to authenticated;
