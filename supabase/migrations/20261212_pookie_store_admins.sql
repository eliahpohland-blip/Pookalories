-- Pookie Store: server-managed administrator grants.
-- Access is granted only by the Store API using the server-side activation secret.
create table if not exists public.store_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  activated_at timestamptz not null default now()
);
alter table public.store_admins enable row level security;
-- No client-facing policies: only the API service role can read/write this table.
