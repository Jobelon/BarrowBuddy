alter table public.borrow_requests
  add column if not exists requested_start_at timestamptz,
  add column if not exists requested_end_at timestamptz,
  add column if not exists due_at timestamptz,
  add column if not exists meetup_spot text,
  add column if not exists borrower_note text;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'borrow_requests_requested_dates_pair_ck'
      and conrelid = 'public.borrow_requests'::regclass
  ) then
    alter table public.borrow_requests
      add constraint borrow_requests_requested_dates_pair_ck
      check ((requested_start_at is null) = (requested_end_at is null));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'borrow_requests_requested_dates_order_ck'
      and conrelid = 'public.borrow_requests'::regclass
  ) then
    alter table public.borrow_requests
      add constraint borrow_requests_requested_dates_order_ck
      check (requested_start_at is null or requested_start_at < requested_end_at);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'borrow_requests_meetup_spot_length_ck'
      and conrelid = 'public.borrow_requests'::regclass
  ) then
    alter table public.borrow_requests
      add constraint borrow_requests_meetup_spot_length_ck
      check (meetup_spot is null or char_length(btrim(meetup_spot)) between 1 and 120);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'borrow_requests_borrower_note_length_ck'
      and conrelid = 'public.borrow_requests'::regclass
  ) then
    alter table public.borrow_requests
      add constraint borrow_requests_borrower_note_length_ck
      check (borrower_note is null or char_length(borrower_note) <= 1000);
  end if;
end;
$migration$;

create index if not exists borrow_requests_borrower_due_idx
  on public.borrow_requests (borrower_id, status, due_at);
create index if not exists borrow_requests_item_due_idx
  on public.borrow_requests (item_id, status, due_at);

comment on column public.borrow_requests.requested_start_at is
  'Borrower-proposed start time; null for requests created before scheduling was added.';
comment on column public.borrow_requests.requested_end_at is
  'Borrower-proposed end time; the owner confirms a return deadline when accepting.';
comment on column public.borrow_requests.due_at is
  'Owner-confirmed return deadline for an accepted loan.';
comment on column public.borrow_requests.meetup_spot is
  'Borrower-proposed campus pickup location.';
comment on column public.borrow_requests.borrower_note is
  'Optional note from the borrower to the item owner.';

create function borrowbuddy_private.request_item_with_details(
  p_item_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_meetup_spot text,
  p_note text default null
)
returns public.borrow_requests
language plpgsql security definer
set search_path = ''
as $$
declare
  item public.items;
  request public.borrow_requests;
  meetup text := btrim(coalesce(p_meetup_spot, ''));
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;

  if p_start_at is null or p_end_at is null or p_start_at >= p_end_at
    or p_start_at < now() - interval '24 hours'
    or p_end_at <= now()
    or p_end_at > now() + interval '90 days'
    or char_length(meetup) not between 1 and 120
    or char_length(coalesce(note, '')) > 1000 then
    raise exception 'Enter a valid date range, campus meetup spot, and note.' using errcode = '22023';
  end if;

  select * into item from public.items where id = p_item_id for update;
  if not found or not item.is_available then
    raise exception 'This item is unavailable.';
  end if;
  if item.owner_id = (select auth.uid()) then
    raise exception 'You cannot borrow your own item.';
  end if;
  if not exists (select 1 from public.profiles where id = (select auth.uid())) then
    raise exception 'Create your profile before requesting an item.';
  end if;

  insert into public.borrow_requests (
    item_id, borrower_id, requested_start_at, requested_end_at, meetup_spot, borrower_note
  ) values (
    p_item_id, (select auth.uid()), p_start_at, p_end_at, meetup, note
  )
  on conflict (item_id, borrower_id) where status = 'pending' do nothing
  returning * into request;

  if not found then
    select * into request from public.borrow_requests
    where item_id = p_item_id and borrower_id = (select auth.uid()) and status = 'pending';
  end if;

  return request;
end;
$$;

create function borrowbuddy_private.accept_borrow_request(
  p_request_id uuid,
  p_due_at timestamptz default null
)
returns public.borrow_requests
language plpgsql security definer
set search_path = ''
as $$
declare
  item public.items;
  request public.borrow_requests;
  deadline timestamptz;
  actor uuid := auth.uid();
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;

  select items.* into item from public.items
  join public.borrow_requests on borrow_requests.item_id = items.id
  where borrow_requests.id = p_request_id
    and items.owner_id = actor
  for update of items;
  if not found then
    raise exception 'Borrow request not found.';
  end if;

  select * into strict request from public.borrow_requests where id = p_request_id;
  if request.status <> 'pending' or not item.is_available then
    raise exception 'Only a pending request for an available item can be accepted.';
  end if;

  deadline := coalesce(p_due_at, request.requested_end_at, request.due_at);
  if deadline is null or deadline <= now() or deadline > now() + interval '90 days'
    or (request.requested_start_at is not null and deadline <= request.requested_start_at) then
    raise exception 'Choose a return deadline within the next 90 days.' using errcode = '22023';
  end if;

  update public.borrow_requests
  set status = 'accepted', accepted_at = now(), due_at = deadline
  where id = p_request_id;
  update public.borrow_requests
  set status = 'declined'
  where item_id = item.id and status = 'pending';
  update public.items set is_available = false where id = item.id;

  select * into strict request from public.borrow_requests where id = p_request_id;
  return request;
end;
$$;

create function public.request_item_with_details(
  p_item_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_meetup_spot text,
  p_note text default null
)
returns public.borrow_requests
language sql
set search_path = ''
as $$
  select borrowbuddy_private.request_item_with_details(
    p_item_id, p_start_at, p_end_at, p_meetup_spot, p_note
  );
$$;

create function public.accept_borrow_request(
  p_request_id uuid,
  p_due_at timestamptz default null
)
returns public.borrow_requests
language sql
set search_path = ''
as $$
  select borrowbuddy_private.accept_borrow_request(p_request_id, p_due_at);
$$;

revoke execute on function
  borrowbuddy_private.request_item_with_details(uuid, timestamptz, timestamptz, text, text),
  borrowbuddy_private.accept_borrow_request(uuid, timestamptz),
  public.request_item_with_details(uuid, timestamptz, timestamptz, text, text),
  public.accept_borrow_request(uuid, timestamptz)
  from public, anon, authenticated;

grant execute on function
  borrowbuddy_private.request_item_with_details(uuid, timestamptz, timestamptz, text, text),
  borrowbuddy_private.accept_borrow_request(uuid, timestamptz),
  public.request_item_with_details(uuid, timestamptz, timestamptz, text, text),
  public.accept_borrow_request(uuid, timestamptz)
  to authenticated;

comment on function public.request_item_with_details(uuid, timestamptz, timestamptz, text, text) is
  'Create or return the authenticated borrower’s pending request with dates, campus meetup spot, and optional note.';
comment on function public.accept_borrow_request(uuid, timestamptz) is
  'Accept a pending request as the item owner and set its confirmed return deadline.';
