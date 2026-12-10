-- Pookalories cloud sync
-- Run this once in Supabase Dashboard -> SQL Editor.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  schema_version integer not null default 2,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;

drop policy if exists "Users can read their own Pookalories data" on public.user_data;
create policy "Users can read their own Pookalories data"
  on public.user_data for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own Pookalories data" on public.user_data;
create policy "Users can insert their own Pookalories data"
  on public.user_data for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own Pookalories data" on public.user_data;
create policy "Users can update their own Pookalories data"
  on public.user_data for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- No client-side delete policy: signing out must never delete cloud data.
