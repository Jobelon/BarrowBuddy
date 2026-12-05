-- Lender and item ratings extend the borrower review flow already on main.
-- Borrower leaderboards use borrower_reviews, including all existing reviews.

alter table public.items
  add column rating_sum numeric not null default 0 check (rating_sum >= 0),
  add column rating_count integer not null default 0 check (rating_count >= 0),
  add column rating_avg numeric(3, 2) generated always as (
    round(rating_sum / nullif(rating_count, 0), 2)
  ) stored,
  add column rating_score numeric(4, 3) generated always as (
    case when rating_count > 0 then round((rating_sum + 3 * 3.5) / (rating_count + 3), 3) end
  ) stored;

create index items_available_rating_idx
  on public.items (rating_score desc nulls last, created_at desc, id)
  where is_available and archived_at is null;

create table public.ratings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.borrow_requests(id) on delete cascade,
  kind text not null check (kind in ('lender', 'item')),
  rater_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid references public.profiles(id) on delete cascade,
  item_id uuid references public.items(id) on delete cascade,
  stars numeric(2, 1) not null check (stars between 0.5 and 5 and stars * 2 = trunc(stars * 2)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ratings_one_per_request_kind unique (request_id, kind),
  constraint ratings_target_matches_kind check (
    (kind = 'item' and item_id is not null and subject_id is null)
    or (kind = 'lender' and subject_id is not null and item_id is null)
  ),
  constraint ratings_not_self check (subject_id is distinct from rater_id)
);

create index ratings_subject_idx on public.ratings (subject_id) where subject_id is not null;
create index ratings_item_idx on public.ratings (item_id) where item_id is not null;
create index ratings_rater_idx on public.ratings (rater_id);

alter table public.ratings enable row level security;
revoke all on public.ratings from public, anon, authenticated;
grant select on public.ratings to authenticated;

create policy ratings_read on public.ratings for select to authenticated
  using ((select borrowbuddy_private.is_verified_student())
    and (rater_id = (select auth.uid()) or (select borrowbuddy_private.is_admin())));

-- Apply each change against the locked item row. Concurrent writes accumulate
-- instead of overwriting a total computed from an earlier snapshot.
create function borrowbuddy_private.update_item_rating_totals()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  changed public.ratings := case when tg_op = 'DELETE' then old else new end;
  previous_stars numeric := case when tg_op = 'INSERT' then 0 else old.stars end;
  next_stars numeric := case when tg_op = 'DELETE' then 0 else new.stars end;
  count_delta integer := case tg_op when 'INSERT' then 1 when 'DELETE' then -1 else 0 end;
begin
  if changed.kind = 'item' then
    update public.items
    set rating_sum = rating_sum + next_stars - previous_stars,
        rating_count = rating_count + count_delta
    where id = changed.item_id;
  end if;
  return null;
end;
$$;

create trigger ratings_update_item_totals
after insert or update of stars or delete on public.ratings
for each row execute function borrowbuddy_private.update_item_rating_totals();

create function public.submit_rating(p_request_id uuid, p_kind text, p_stars numeric)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  loan record;
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('lender', 'item') then
    raise exception 'Choose a lender or item rating.' using errcode = '22023';
  end if;
  if p_stars is null or p_stars < 0.5 or p_stars > 5 or p_stars * 2 <> trunc(p_stars * 2) then
    raise exception 'Choose 0.5 to 5 stars, in half-star steps.' using errcode = '22023';
  end if;

  select r.borrower_id, r.status, r.item_id, i.owner_id into loan
  from public.borrow_requests r
  join public.items i on i.id = r.item_id
  where r.id = p_request_id and r.borrower_id = (select auth.uid());
  if not found then
    raise exception 'Borrow request not found.' using errcode = 'P0002';
  end if;
  if loan.status <> 'returned' then
    raise exception 'You can rate this once the item has been returned.' using errcode = '22023';
  end if;

  insert into public.ratings (request_id, kind, rater_id, subject_id, item_id, stars)
  values (p_request_id, p_kind, loan.borrower_id,
    case when p_kind = 'lender' then loan.owner_id end,
    case when p_kind = 'item' then loan.item_id end,
    p_stars)
  on conflict (request_id, kind)
  do update set stars = excluded.stars, updated_at = now();
end;
$$;

create function public.get_profile_rating_stats(p_profile_id uuid)
returns table (borrower_avg numeric, borrower_count bigint, lender_avg numeric, lender_count bigint)
language sql stable security definer
set search_path = ''
as $$
  select b.average_stars, b.review_count, l.avg_stars, l.total
  from public.profiles p
  cross join lateral public.get_borrower_rating(p.id) b
  cross join lateral (
    select round(avg(r.stars), 1) as avg_stars, count(*) as total
    from public.ratings r where r.subject_id = p.id and r.kind = 'lender'
  ) l
  where p.id = p_profile_id and p.role = 'student' and p.suspended_at is null
    and (select borrowbuddy_private.is_verified_student());
$$;

create function public.get_rating_leaderboard(p_kind text, p_limit integer default 20)
returns table (profile_id uuid, full_name text, rating_avg numeric, rating_count bigint, rank bigint)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('borrower', 'lender') then
    raise exception 'Unknown leaderboard.' using errcode = '22023';
  end if;

  return query
  with totals as (
    select r.borrower_id as student_id, sum(r.stars) as stars, count(*) as total
    from public.borrower_reviews r
    where p_kind = 'borrower'
    group by r.borrower_id
    union all
    select r.subject_id, sum(r.stars), count(*)
    from public.ratings r
    where p_kind = 'lender' and r.kind = 'lender'
    group by r.subject_id
  ), scored as (
    select p.id as student_id, p.full_name as student_name, t.total,
      round(t.stars / t.total, 1) as avg_stars,
      round((t.stars + 3 * 3.5) / (t.total + 3), 3) as score
    from totals t
    join public.profiles p on p.id = t.student_id
    where p.role = 'student' and p.suspended_at is null
  ), ranked as (
    select s.*, rank() over (order by s.score desc, s.total desc) as place,
      row_number() over (order by s.score desc, s.total desc, s.student_name, s.student_id) as position
    from scored s
  )
  select ranked.student_id, ranked.student_name, ranked.avg_stars, ranked.total, ranked.place
  from ranked
  where ranked.position <= least(greatest(coalesce(p_limit, 20), 1), 50)
    or ranked.student_id = (select auth.uid())
  order by ranked.position;
end;
$$;

revoke execute on function borrowbuddy_private.update_item_rating_totals(),
  public.submit_rating(uuid, text, numeric), public.get_profile_rating_stats(uuid),
  public.get_rating_leaderboard(text, integer) from public, anon, authenticated;

grant execute on function public.submit_rating(uuid, text, numeric), public.get_profile_rating_stats(uuid),
  public.get_rating_leaderboard(text, integer) to authenticated;

comment on table public.ratings is
  'Editable half-star ratings a borrower leaves for a lender or item after a return. Borrower feedback stays in borrower_reviews.';
