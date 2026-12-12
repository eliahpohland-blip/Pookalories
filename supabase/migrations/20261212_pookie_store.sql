-- Pookie Store: catalog, releases, installed clients and in-app update notifications.
create table if not exists public.store_apps (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  name text not null check (char_length(name) between 1 and 80),
  description text not null check (char_length(description) between 1 and 500),
  category text not null default 'Apps',
  icon_url text,
  platforms text[] not null default array['web']::text[],
  published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.store_releases (
  id uuid primary key default gen_random_uuid(),
  app_id text not null references public.store_apps(id) on delete cascade,
  version text not null check (version ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}([+-][0-9A-Za-z.-]+)?$'),
  platform text not null check (platform in ('android','web')),
  build_number bigint not null check (build_number > 0),
  changelog jsonb not null default '[]'::jsonb,
  min_supported_version text,
  storage_path text,
  sha256 text,
  file_size bigint,
  status text not null default 'draft' check (status in ('draft','published','withdrawn')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique(app_id, platform, build_number)
);
create index if not exists store_releases_latest_idx on public.store_releases(app_id, platform, build_number desc) where status='published';
create table if not exists public.store_installations (
  user_id uuid not null references auth.users(id) on delete cascade,
  app_id text not null references public.store_apps(id) on delete cascade,
  platform text not null check (platform in ('android','web')),
  installed_version text not null,
  last_seen_at timestamptz not null default now(),
  primary key(user_id, app_id, platform)
);
create table if not exists public.store_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app_id text references public.store_apps(id) on delete cascade,
  release_id uuid references public.store_releases(id) on delete set null,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists store_notifications_user_created_idx on public.store_notifications(user_id, created_at desc);

alter table public.store_apps enable row level security;
alter table public.store_releases enable row level security;
alter table public.store_installations enable row level security;
alter table public.store_notifications enable row level security;

drop policy if exists "Public can read published store apps" on public.store_apps;
create policy "Public can read published store apps" on public.store_apps for select to anon, authenticated using (published=true);
drop policy if exists "Public can read published store releases" on public.store_releases;
create policy "Public can read published store releases" on public.store_releases for select to anon, authenticated using (status='published');
drop policy if exists "Users can manage own store installations" on public.store_installations;
create policy "Users can manage own store installations" on public.store_installations for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists "Users can read own store notifications" on public.store_notifications;
create policy "Users can read own store notifications" on public.store_notifications for select to authenticated using (user_id=auth.uid());
drop policy if exists "Users can mark own store notifications read" on public.store_notifications;
create policy "Users can mark own store notifications read" on public.store_notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());

insert into public.store_apps(id,name,description,category,platforms,published)
values ('pookalories','Pookalories','Kalorien tracken, Mahlzeiten planen und Fortschritte sehen.','Gesundheit & Fitness',array['android','web'],true)
on conflict (id) do update set name=excluded.name, description=excluded.description, category=excluded.category, platforms=excluded.platforms;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('store-releases','store-releases',false,200000000,array['application/vnd.android.package-archive'])
on conflict (id) do update set public=false, file_size_limit=200000000, allowed_mime_types=array['application/vnd.android.package-archive'];
