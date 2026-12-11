-- Pookalories Community: public profile fields, friend relationships and daily tracking scores.
-- Private diary, food, weight and calorie data are intentionally not included here.

create table if not exists public.community_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  friend_code text not null unique check (friend_code ~ '^[A-Z0-9]{10}$'),
  display_name text not null default 'Pookie' check (char_length(display_name) between 1 and 32),
  created_at timestamptz not null default now()
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  constraint friendships_not_self check (requester_id <> addressee_id)
);

create unique index if not exists friendships_unique_pair_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on public.friendships(requester_id, status);
create index if not exists friendships_addressee_idx on public.friendships(addressee_id, status);

create table if not exists public.daily_scores (
  user_id uuid not null references auth.users(id) on delete cascade,
  score_date date not null,
  score integer not null check (score between 0 and 10),
  level integer not null default 1 check (level between 1 and 100000),
  mood text not null default 'Entspannt' check (char_length(mood) <= 32),
  updated_at timestamptz not null default now(),
  primary key (user_id, score_date)
);
create index if not exists daily_scores_date_idx on public.daily_scores(score_date desc, score desc);

create or replace function public.create_community_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_name text;
begin
  requested_name := left(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Pookie'
  ), 32);

  insert into public.community_profiles(user_id, friend_code, display_name)
  values (
    new.id,
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
    requested_name
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_community_profile on auth.users;
create trigger on_auth_user_created_community_profile
  after insert on auth.users
  for each row execute procedure public.create_community_profile_for_new_user();

-- Backfill existing accounts so their friend code exists on first visit.
insert into public.community_profiles(user_id, friend_code, display_name)
select
  u.id,
  upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  left(coalesce(
    u.raw_user_meta_data ->> 'full_name',
    u.raw_user_meta_data ->> 'name',
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Pookie'
  ), 32)
from auth.users u
on conflict (user_id) do nothing;

-- Secure RPC: users can resolve a code without being able to enumerate all profile codes.
create or replace function public.lookup_community_friend_code(requested_code text)
returns table (user_id uuid, friend_code text, display_name text)
language sql
security definer
set search_path = public
as $$
  select cp.user_id, cp.friend_code, cp.display_name
  from public.community_profiles cp
  where auth.uid() is not null
    and cp.friend_code = upper(regexp_replace(coalesce(requested_code, ''), '[^A-Z0-9]', '', 'g'))
  limit 1;
$$;
revoke all on function public.lookup_community_friend_code(text) from public;
grant execute on function public.lookup_community_friend_code(text) to authenticated;

alter table public.community_profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.daily_scores enable row level security;

drop policy if exists "Community profiles visible to connected users" on public.community_profiles;
create policy "Community profiles visible to connected users"
  on public.community_profiles for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.friendships f
      where (f.requester_id = auth.uid() and f.addressee_id = community_profiles.user_id)
         or (f.addressee_id = auth.uid() and f.requester_id = community_profiles.user_id)
    )
  );

drop policy if exists "Users can create own community profile" on public.community_profiles;
create policy "Users can create own community profile"
  on public.community_profiles for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update own community profile" on public.community_profiles;
create policy "Users can update own community profile"
  on public.community_profiles for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can read own friendships" on public.friendships;
create policy "Users can read own friendships"
  on public.friendships for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "Users can send friend requests" on public.friendships;
create policy "Users can send friend requests"
  on public.friendships for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');

drop policy if exists "Recipients can accept incoming requests" on public.friendships;
create policy "Recipients can accept incoming requests"
  on public.friendships for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status = 'accepted');

drop policy if exists "Either side can remove a friendship" on public.friendships;
create policy "Either side can remove a friendship"
  on public.friendships for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "Scores visible to self and accepted friends" on public.daily_scores;
create policy "Scores visible to self and accepted friends"
  on public.daily_scores for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = auth.uid() and f.addressee_id = daily_scores.user_id)
          or (f.addressee_id = auth.uid() and f.requester_id = daily_scores.user_id)
        )
    )
  );

drop policy if exists "Users can publish own daily score" on public.daily_scores;
create policy "Users can publish own daily score"
  on public.daily_scores for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update own daily score" on public.daily_scores;
create policy "Users can update own daily score"
  on public.daily_scores for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete own daily score" on public.daily_scores;
create policy "Users can delete own daily score"
  on public.daily_scores for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update on public.community_profiles to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert, update, delete on public.daily_scores to authenticated;
