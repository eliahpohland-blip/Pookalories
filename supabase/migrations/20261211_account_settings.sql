-- Pookalories account-scoped settings.
-- Gemini API keys and tutorial completion are stored separately from diary/profile exports.
-- Row Level Security restricts access to the authenticated owner of each row.

create table if not exists public.pookalories_account_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gemini_api_key text,
  tutorial_completed boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.pookalories_account_settings enable row level security;

revoke all on table public.pookalories_account_settings from public;
revoke all on table public.pookalories_account_settings from anon;
revoke all on table public.pookalories_account_settings from authenticated;

drop policy if exists "Pookalories account settings read own" on public.pookalories_account_settings;
create policy "Pookalories account settings read own"
  on public.pookalories_account_settings
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Pookalories account settings insert own" on public.pookalories_account_settings;
create policy "Pookalories account settings insert own"
  on public.pookalories_account_settings
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Pookalories account settings update own" on public.pookalories_account_settings;
create policy "Pookalories account settings update own"
  on public.pookalories_account_settings
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on table public.pookalories_account_settings to authenticated;

comment on table public.pookalories_account_settings is
  'Private per-user Pookalories settings. Access is restricted by row-level security.';
comment on column public.pookalories_account_settings.gemini_api_key is
  'User-provided Google Gemini API key; never included in the exported diary/profile payload.';
