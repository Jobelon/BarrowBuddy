-- Only the borrower can read written feedback. Everyone verified can see the
-- aggregate star rating through a function that never returns comments.
create table public.borrower_reviews (
  request_id uuid primary key references public.borrow_requests(id),
  borrower_id uuid not null references public.profiles(id),
  owner_id uuid not null references public.profiles(id),
  stars integer not null check (stars between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);

create index borrower_reviews_borrower_idx on public.borrower_reviews (borrower_id, created_at desc);
create index borrower_reviews_owner_idx on public.borrower_reviews (owner_id);

alter table public.borrower_reviews enable row level security;
revoke all on public.borrower_reviews from public, anon, authenticated;
grant select on public.borrower_reviews to authenticated;

create policy borrower_reviews_read_own on public.borrower_reviews
  for select to authenticated
  using ((select borrowbuddy_private.is_verified_student()) and borrower_id = (select auth.uid()));

create function public.submit_borrower_review(p_request_id uuid, p_stars integer, p_comment text default '')
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  loan record;
  feedback text := btrim(coalesce(p_comment, ''));
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;
  if p_stars is null or p_stars not between 1 and 5 or char_length(feedback) > 1000 then
    raise exception 'Choose 1 to 5 stars and a comment of at most 1000 characters.' using errcode = '22023';
  end if;

  select r.borrower_id, i.owner_id, r.status into loan
  from public.borrow_requests r
  join public.items i on i.id = r.item_id
  where r.id = p_request_id and i.owner_id = (select auth.uid())
  for update of r;
  if not found or loan.status <> 'returned' then
    raise exception 'Only the owner can review a borrower after the item is returned.' using errcode = '42501';
  end if;

  insert into public.borrower_reviews (request_id, borrower_id, owner_id, stars, comment)
    values (p_request_id, loan.borrower_id, loan.owner_id, p_stars, feedback);
end;
$$;

create function public.get_borrower_rating(p_borrower_id uuid)
returns table (average_stars numeric, review_count bigint)
language sql stable security definer
set search_path = ''
as $$
  select round(avg(stars), 1), count(*)
  from public.borrower_reviews
  where borrower_id = p_borrower_id
    and (select borrowbuddy_private.is_verified_student());
$$;

-- Owners can tell whether they already submitted a review, without reading
-- its private comment or the borrower's review history.
create function public.get_my_reviewed_request_ids()
returns table (request_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select request_id from public.borrower_reviews
  where owner_id = (select auth.uid())
    and (select borrowbuddy_private.is_verified_student());
$$;

revoke execute on function public.submit_borrower_review(uuid, integer, text),
  public.get_borrower_rating(uuid), public.get_my_reviewed_request_ids()
  from public, anon, authenticated;
grant execute on function public.submit_borrower_review(uuid, integer, text),
  public.get_borrower_rating(uuid), public.get_my_reviewed_request_ids()
  to authenticated;
