-- Pookalories Cloud-Sync: ein Datensatz pro angemeldetem Supabase-Konto.
-- Die user_id ist die stabile Konto-ID; die E-Mail-Adresse ist der Login-Name.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  schema_version integer not null default 2 check (schema_version in (1, 2)),
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;
drop policy if exists "Users can manage own Pookalories data" on public.user_data;
create policy "Users can manage own Pookalories data"
  on public.user_data for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Pookalories Cloud-Sync-Grundlage (optional, noch nicht mit dem Frontend verbunden).
-- Erst ausführen, wenn ein eigenes Supabase-Projekt angelegt wurde.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Pookie',
  calorie_goal integer not null default 2000 check (calorie_goal between 500 and 10000),
  protein_goal_g numeric(7,2) not null default 130,
  carbs_goal_g numeric(7,2) not null default 220,
  fat_goal_g numeric(7,2) not null default 70,
  water_goal_ml integer not null default 2000,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.diary_entries (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  meal_type text not null check (meal_type in ('Frühstück','Mittagessen','Abendessen','Snack')),
  food_name text not null,
  food_source text not null,
  grams numeric(9,2) not null check (grams > 0),
  energy_kcal numeric(9,2) not null check (energy_kcal >= 0),
  protein_g numeric(9,2) not null default 0,
  carbs_g numeric(9,2) not null default 0,
  fat_g numeric(9,2) not null default 0,
  entry_type text not null default 'single-food' check (entry_type in ('single-food','estimated-meal')),
  input_description text,
  confidence_percent integer check (confidence_percent between 0 and 100),
  confidence_kind text check (confidence_kind in ('database-quality','portion-estimate')),
  confidence_note text,
  components jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.water_entries (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  amount_ml integer not null check (amount_ml between 1 and 2000),
  created_at timestamptz not null default now()
);

create table if not exists public.weight_entries (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  weight_kg numeric(6,2) not null check (weight_kg between 20 and 400),
  note text,
  created_at timestamptz not null default now()
);



-- Idempotente Ergänzung für bestehende lokale Test-Schemas aus Projektbasis 0.2.
alter table public.diary_entries add column if not exists entry_type text not null default 'single-food';
alter table public.diary_entries add column if not exists input_description text;
alter table public.diary_entries add column if not exists confidence_percent integer;
alter table public.diary_entries add column if not exists confidence_kind text;
alter table public.diary_entries add column if not exists confidence_note text;
alter table public.diary_entries add column if not exists components jsonb;

create index if not exists diary_entries_user_date_idx on public.diary_entries(user_id, entry_date desc);
create index if not exists water_entries_user_date_idx on public.water_entries(user_id, entry_date desc);
create index if not exists weight_entries_user_date_idx on public.weight_entries(user_id, entry_date desc);

alter table public.profiles enable row level security;
alter table public.diary_entries enable row level security;
alter table public.water_entries enable row level security;
alter table public.weight_entries enable row level security;

create policy "Users can read own profile" on public.profiles for select using (auth.uid() = user_id);
create policy "Users can insert own profile" on public.profiles for insert with check (auth.uid() = user_id);
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can manage own diary entries" on public.diary_entries for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can manage own water entries" on public.water_entries for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can manage own weight entries" on public.weight_entries for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
