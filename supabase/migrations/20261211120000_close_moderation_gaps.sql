-- Close three gaps found in review:
-- 1. Removed listings (and their photos) stayed readable to everyone through the API.
-- 2. The original request_item and update_borrow_request('accept') skipped the dates, meetup
--    spot, and return deadline that the app now requires.
-- 3. Items of suspended students could still receive borrow requests through the API.

-- Students who already borrowed or discussed an item keep seeing it, so History, Borrow
-- requests, and Conversations still show its name and photo after removal. Security definer
-- avoids a policy loop: borrow_requests and listing_threads policies read items.
create function borrowbuddy_private.is_item_participant(p_item_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.borrow_requests
    where item_id = p_item_id and borrower_id = (select auth.uid())
  ) or exists (
    select 1 from public.listing_threads
    where item_id = p_item_id and borrower_id = (select auth.uid())
  );
$$;

revoke execute on function borrowbuddy_private.is_item_participant(uuid) from public, anon, authenticated;
grant execute on function borrowbuddy_private.is_item_participant(uuid) to authenticated;

-- Listing photos follow this policy too: listing_pictures_read checks items under the caller's RLS.
alter policy items_read on public.items
  using (
    (select borrowbuddy_private.is_verified_student())
    and (
      owner_id = (select auth.uid())
      or (select borrowbuddy_private.is_admin())
      or (archived_at is null and not borrowbuddy_private.is_suspended(owner_id))
      or borrowbuddy_private.is_item_participant(id)
    )
  );

-- No new conversations about removed listings. Existing ones keep working.
alter policy listing_threads_create on public.listing_threads
  with check (
    (select borrowbuddy_private.is_verified_student())
    and borrower_id = (select auth.uid())
    and exists (
      select 1 from public.items
      where items.id = listing_threads.item_id
        and items.owner_id <> (select auth.uid())
        and items.archived_at is null
    )
  );

-- Enforce the borrowing rules on the table itself, whichever function writes the row.
create function borrowbuddy_private.enforce_borrow_request_rules()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  listing public.items;
begin
  if tg_op = 'INSERT' then
    select * into listing from public.items where id = new.item_id;
    if not found or listing.archived_at is not null or borrowbuddy_private.is_suspended(listing.owner_id) then
      raise exception 'This item is unavailable.' using errcode = '23514';
    end if;
    if new.requested_start_at is null or new.requested_end_at is null or new.meetup_spot is null then
      raise exception 'Choose dates and a campus meetup spot for this request.' using errcode = '23514';
    end if;
  end if;

  if new.status = 'accepted' and new.due_at is null
    and (tg_op = 'INSERT' or old.status is distinct from 'accepted') then
    raise exception 'Set a return deadline when approving a request.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function borrowbuddy_private.enforce_borrow_request_rules() from public, anon, authenticated;

create trigger borrow_requests_enforce_rules
  before insert or update of status on public.borrow_requests
  for each row execute function borrowbuddy_private.enforce_borrow_request_rules();

-- The app uses request_item_with_details. The original function is no longer callable.
revoke execute on function public.request_item(uuid), borrowbuddy_private.request_item(uuid)
  from public, anon, authenticated;
