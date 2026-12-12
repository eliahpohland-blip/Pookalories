-- Harden friend-request acceptance.
-- The client may create a pending request and remove a relationship, but it may not
-- directly mutate the participants or status of an existing friendship row.

drop policy if exists "Recipients can accept incoming requests" on public.friendships;

revoke update on public.friendships from authenticated;

create or replace function public.accept_community_friend_request(request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  changed_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.friendships
     set status = 'accepted',
         accepted_at = now()
   where id = request_id
     and addressee_id = auth.uid()
     and status = 'pending';

  get diagnostics changed_rows = row_count;
  return changed_rows = 1;
end;
$$;

revoke all on function public.accept_community_friend_request(uuid) from public;
revoke all on function public.accept_community_friend_request(uuid) from anon;
grant execute on function public.accept_community_friend_request(uuid) to authenticated;
