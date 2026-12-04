-- Students can report a listing or another student; system administrators review the reports.
-- An administrator is a confirmed CIT account whose profile role is 'admin'. Promote one from the
-- SQL editor (service role): update public.profiles set role = 'admin' where id = '<user-id>';

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('student', 'admin'));

create function borrowbuddy_private.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select borrowbuddy_private.is_verified_student() and exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'
  );
$$;

create function public.is_admin()
returns boolean
language sql stable
set search_path = ''
as $$
  select borrowbuddy_private.is_admin();
$$;

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  item_id uuid references public.items(id) on delete set null,
  reported_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in ('scam', 'inappropriate', 'harassment', 'not_returned', 'damaged', 'spam', 'other')),
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  constraint reports_has_subject check (item_id is not null or reported_user_id is not null),
  constraint reports_not_self check (reported_user_id is distinct from reporter_id)
);

create index reports_status_idx on public.reports (status, created_at desc);
create index reports_reporter_idx on public.reports (reporter_id);
-- One open report per reporter and subject, so repeated clicks do not pile up.
create unique index reports_one_open_idx on public.reports (
  reporter_id,
  coalesce(item_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(reported_user_id, '00000000-0000-0000-0000-000000000000'::uuid)
) where status = 'open';

alter table public.reports enable row level security;
revoke all on public.reports from public, anon, authenticated;
grant select on public.reports to authenticated;
grant insert (item_id, reported_user_id, reason, details) on public.reports to authenticated;

create policy reports_read on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select borrowbuddy_private.is_admin()));
create policy reports_create on public.reports for insert to authenticated
  with check ((select borrowbuddy_private.is_verified_student()) and reporter_id = (select auth.uid()));

-- Administrators close a report, optionally removing the reported listing in the same step.
create function borrowbuddy_private.review_report(p_report_id uuid, p_status text, p_note text, p_remove_listing boolean)
returns public.reports
language plpgsql security definer
set search_path = ''
as $$
declare
  report public.reports;
begin
  if not borrowbuddy_private.is_admin() then
    raise exception 'Only administrators can review reports.' using errcode = '42501';
  end if;
  if p_status not in ('open', 'resolved', 'dismissed') then
    raise exception 'Unknown report status.' using errcode = '22023';
  end if;

  select * into report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found.' using errcode = 'P0002';
  end if;

  if p_remove_listing and report.item_id is not null then
    if exists (select 1 from public.borrow_requests where item_id = report.item_id and status = 'accepted') then
      raise exception 'This item is on loan. Wait until it is returned before removing the listing.';
    end if;
    update public.borrow_requests set status = 'declined' where item_id = report.item_id and status = 'pending';
    update public.items set archived_at = coalesce(archived_at, now()), is_available = false where id = report.item_id;
  end if;

  update public.reports
    set status = p_status,
        admin_note = nullif(btrim(coalesce(p_note, '')), ''),
        reviewed_at = case when p_status = 'open' then null else now() end,
        reviewed_by = case when p_status = 'open' then null else (select auth.uid()) end
    where id = p_report_id
    returning * into report;
  return report;
end;
$$;

create function public.review_report(p_report_id uuid, p_status text, p_note text default null, p_remove_listing boolean default false)
returns public.reports
language sql
set search_path = ''
as $$
  select borrowbuddy_private.review_report(p_report_id, p_status, p_note, p_remove_listing);
$$;

revoke execute on function borrowbuddy_private.is_admin(), public.is_admin(),
  borrowbuddy_private.review_report(uuid, text, text, boolean), public.review_report(uuid, text, text, boolean)
  from public, anon, authenticated;
grant execute on function borrowbuddy_private.is_admin(), public.is_admin(),
  borrowbuddy_private.review_report(uuid, text, text, boolean), public.review_report(uuid, text, text, boolean)
  to authenticated;
