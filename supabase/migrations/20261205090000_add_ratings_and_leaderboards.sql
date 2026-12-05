-- Ratings and leaderboards. Run after 20261204170000_add_admin_console.sql.
--
-- Once a loan is marked returned, the two people involved can rate it:
--   kind 'borrower'  the item owner rates the person who borrowed it
--   kind 'lender'    the borrower rates the item owner
--   kind 'item'      the borrower rates the item itself
-- Ratings are 0.5 to 5 stars in half-star steps, one per request and kind, and can be changed later.
--
-- Individual ratings are private: a student reads only the ratings they gave. Everyone else sees
-- the totals, which a trigger keeps on public.items (item totals) and public.profile_rating_stats
-- (a student's totals as a borrower and as a lender).

-- Rankings use a smoothed score so one 5-star rating cannot outrank someone with many good ratings:
-- (sum of stars + 3 * 3.5) / (number of ratings + 3). The plain average is still stored and shown.
create function borrowbuddy_private.rating_score(p_avg numeric, p_count integer)
returns numeric
language sql immutable
set search_path = ''
as $$
  select case when coalesce(p_count, 0) > 0
    then round((p_avg * p_count + 3 * 3.5) / (p_count + 3), 3) end;
$$;

alter table public.items
  add column rating_avg numeric(3, 2) check (rating_avg is null or rating_avg between 0.5 and 5),
  add column rating_count integer not null default 0 check (rating_count >= 0),
  add column rating_score numeric(4, 3);

-- Serves Browse's "Top rated" sort: rated items first, newest first among equals.
create index items_available_rating_idx
  on public.items (rating_score desc nulls last, created_at desc, id)
  where is_available and archived_at is null;

create table public.profile_rating_stats (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  borrower_avg numeric(3, 2),
  borrower_count integer not null default 0 check (borrower_count >= 0),
  borrower_score numeric(4, 3),
  lender_avg numeric(3, 2),
  lender_count integer not null default 0 check (lender_count >= 0),
  lender_score numeric(4, 3),
  updated_at timestamptz not null default now()
);

create index profile_rating_stats_borrower_idx on public.profile_rating_stats (borrower_score desc)
  where borrower_count > 0;
create index profile_rating_stats_lender_idx on public.profile_rating_stats (lender_score desc)
  where lender_count > 0;

create table public.ratings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.borrow_requests(id) on delete cascade,
  kind text not null check (kind in ('borrower', 'lender', 'item')),
  rater_id uuid not null references public.profiles(id) on delete cascade,
  -- The student being rated (borrower and lender ratings) or the item being rated (item ratings).
  subject_id uuid references public.profiles(id) on delete cascade,
  item_id uuid references public.items(id) on delete cascade,
  stars numeric(2, 1) not null check (stars between 0.5 and 5 and stars * 2 = trunc(stars * 2)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ratings_one_per_request_kind unique (request_id, kind),
  constraint ratings_target_matches_kind check (
    (kind = 'item' and item_id is not null and subject_id is null)
    or (kind <> 'item' and subject_id is not null and item_id is null)
  ),
  constraint ratings_not_self check (subject_id is distinct from rater_id)
);

create index ratings_subject_idx on public.ratings (subject_id, kind) where subject_id is not null;
create index ratings_item_idx on public.ratings (item_id) where item_id is not null;
create index ratings_rater_idx on public.ratings (rater_id);

alter table public.ratings enable row level security;
alter table public.profile_rating_stats enable row level security;

revoke all on public.ratings, public.profile_rating_stats from public, anon, authenticated;
grant select on public.ratings, public.profile_rating_stats to authenticated;

-- Students read the ratings they gave (so the app can show "your rating"); administrators read all.
create policy ratings_read on public.ratings for select to authenticated
  using (
    (select borrowbuddy_private.is_verified_student())
    and (rater_id = (select auth.uid()) or (select borrowbuddy_private.is_admin()))
  );

-- Totals are visible to every verified student, except for suspended accounts.
create policy profile_rating_stats_read on public.profile_rating_stats for select to authenticated
  using (
    (select borrowbuddy_private.is_verified_student())
    and (profile_id = (select auth.uid()) or not borrowbuddy_private.is_suspended(profile_id))
  );

-- Recalculate the affected totals whenever a rating is added or changed.
create function borrowbuddy_private.refresh_rating_totals()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  changed public.ratings := case when tg_op = 'DELETE' then old else new end;
  total_avg numeric;
  total_count integer;
begin
  select round(avg(stars), 2), count(*)::integer into total_avg, total_count
  from public.ratings
  where kind = changed.kind
    and case when changed.kind = 'item'
      then item_id = changed.item_id else subject_id = changed.subject_id end;

  if changed.kind = 'item' then
    update public.items
    set rating_avg = total_avg,
        rating_count = total_count,
        rating_score = borrowbuddy_private.rating_score(total_avg, total_count)
    where id = changed.item_id;
  else
    insert into public.profile_rating_stats (profile_id) values (changed.subject_id)
    on conflict (profile_id) do nothing;

    if changed.kind = 'borrower' then
      update public.profile_rating_stats
      set borrower_avg = total_avg,
          borrower_count = total_count,
          borrower_score = borrowbuddy_private.rating_score(total_avg, total_count),
          updated_at = now()
      where profile_id = changed.subject_id;
    else
      update public.profile_rating_stats
      set lender_avg = total_avg,
          lender_count = total_count,
          lender_score = borrowbuddy_private.rating_score(total_avg, total_count),
          updated_at = now()
      where profile_id = changed.subject_id;
    end if;
  end if;
  return null;
end;
$$;

create trigger ratings_refresh_totals
after insert or update of stars or delete on public.ratings
for each row execute function borrowbuddy_private.refresh_rating_totals();

-- Give or change a rating for a returned loan.
create function borrowbuddy_private.submit_rating(p_request_id uuid, p_kind text, p_stars numeric)
returns public.ratings
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  loan public.borrow_requests;
  item_owner uuid;
  saved public.ratings;
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('borrower', 'lender', 'item') then
    raise exception 'Unknown rating type.' using errcode = '22023';
  end if;
  if p_stars is null or p_stars < 0.5 or p_stars > 5 or p_stars * 2 <> trunc(p_stars * 2) then
    raise exception 'Choose 0.5 to 5 stars, in half-star steps.' using errcode = '22023';
  end if;

  select * into loan from public.borrow_requests where id = p_request_id;
  if not found then
    raise exception 'Borrow request not found.' using errcode = 'P0002';
  end if;
  select owner_id into item_owner from public.items where id = loan.item_id;
  if actor is distinct from loan.borrower_id and actor is distinct from item_owner then
    raise exception 'Borrow request not found.' using errcode = 'P0002';
  end if;
  if loan.status <> 'returned' then
    raise exception 'You can rate this once the item has been returned.' using errcode = '22023';
  end if;

  if p_kind = 'borrower' and actor is distinct from item_owner then
    raise exception 'Only the item owner can rate the borrower.' using errcode = '42501';
  end if;
  if p_kind <> 'borrower' and actor is distinct from loan.borrower_id then
    raise exception 'Only the borrower can rate the lender or the item.' using errcode = '42501';
  end if;

  insert into public.ratings (request_id, kind, rater_id, subject_id, item_id, stars)
  values (
    p_request_id, p_kind, actor,
    case p_kind when 'borrower' then loan.borrower_id when 'lender' then item_owner end,
    case p_kind when 'item' then loan.item_id end,
    p_stars
  )
  on conflict (request_id, kind)
  do update set stars = excluded.stars, updated_at = now()
  returning * into saved;

  return saved;
end;
$$;

-- The leaderboard for one role, best first. Returns the top p_limit students (at most 50) plus the
-- signed-in student's own row when they are ranked lower, so they can always find themselves.
create function borrowbuddy_private.rating_leaderboard(p_kind text, p_limit integer default 20)
returns table (profile_id uuid, full_name text, rating_avg numeric, rating_count integer, rank bigint)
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
  with scored as (
    select s.profile_id as student_id, p.full_name as student_name,
      case p_kind when 'borrower' then s.borrower_avg else s.lender_avg end as avg_stars,
      case p_kind when 'borrower' then s.borrower_count else s.lender_count end as total,
      case p_kind when 'borrower' then s.borrower_score else s.lender_score end as score
    from public.profile_rating_stats s
    join public.profiles p on p.id = s.profile_id
    where p.suspended_at is null
  ), ranked as (
    select scored.*, rank() over (order by scored.score desc, scored.total desc) as place
    from scored
    where scored.total > 0
  )
  select ranked.student_id, ranked.student_name, ranked.avg_stars, ranked.total, ranked.place
  from ranked
  where ranked.place <= least(greatest(coalesce(p_limit, 20), 1), 50)
    or ranked.student_id = (select auth.uid())
  order by ranked.place, ranked.student_name, ranked.student_id;
end;
$$;

create function public.submit_rating(p_request_id uuid, p_kind text, p_stars numeric)
returns public.ratings
language sql
set search_path = ''
as $$
  select borrowbuddy_private.submit_rating(p_request_id, p_kind, p_stars);
$$;

create function public.get_rating_leaderboard(p_kind text, p_limit integer default 20)
returns table (profile_id uuid, full_name text, rating_avg numeric, rating_count integer, rank bigint)
language sql stable
set search_path = ''
as $$
  select * from borrowbuddy_private.rating_leaderboard(p_kind, p_limit);
$$;

revoke execute on function
  borrowbuddy_private.rating_score(numeric, integer),
  borrowbuddy_private.refresh_rating_totals(),
  borrowbuddy_private.submit_rating(uuid, text, numeric),
  borrowbuddy_private.rating_leaderboard(text, integer),
  public.submit_rating(uuid, text, numeric),
  public.get_rating_leaderboard(text, integer)
  from public, anon, authenticated;

grant execute on function
  borrowbuddy_private.submit_rating(uuid, text, numeric),
  borrowbuddy_private.rating_leaderboard(text, integer),
  public.submit_rating(uuid, text, numeric),
  public.get_rating_leaderboard(text, integer)
  to authenticated;

comment on table public.ratings is
  'One half-star rating (0.5 to 5) per returned loan and kind: borrower, lender, or item. Written only through submit_rating.';
comment on table public.profile_rating_stats is
  'A student''s rating totals as a borrower and as a lender, maintained by a trigger on public.ratings.';
