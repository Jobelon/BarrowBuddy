-- System administrator console: account suspension, roles, overview numbers, listing removal,
-- and an audit log of every admin action. Run after 20261204150000_add_reports_and_admin_role.sql.

alter table public.profiles
  add column suspended_at timestamptz,
  add column suspended_reason text check (suspended_reason is null or char_length(suspended_reason) <= 500);

-- Suspended accounts lose access to all app data. Every policy and RPC already goes through this check.
create or replace function borrowbuddy_private.is_verified_student()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users
    where id = (select auth.uid())
      and email_confirmed_at is not null
      and borrowbuddy_private.is_cit_email(email)
      and not is_anonymous
  ) and not exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and suspended_at is not null
  );
$$;

create function borrowbuddy_private.is_suspended(p_profile_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_profile_id and suspended_at is not null);
$$;

-- Listings from suspended students disappear from Browse and come back when the suspension is lifted.
alter policy items_read on public.items
  using (
    (select borrowbuddy_private.is_verified_student())
    and (
      owner_id = (select auth.uid())
      or not borrowbuddy_private.is_suspended(owner_id)
      or (select borrowbuddy_private.is_admin())
    )
  );

-- The signed-in account's role and suspension, readable even while suspended so the app can explain it.
create function public.my_account()
returns table (role text, suspended_at timestamptz, suspended_reason text)
language sql stable security definer
set search_path = ''
as $$
  select p.role, p.suspended_at, p.suspended_reason
  from public.profiles p
  where p.id = (select auth.uid());
$$;

create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_profile_id uuid references public.profiles(id) on delete set null,
  target_item_id uuid references public.items(id) on delete set null,
  details text check (details is null or char_length(details) <= 1000),
  created_at timestamptz not null default now()
);
create index admin_audit_log_created_idx on public.admin_audit_log (created_at desc);

alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;
grant select on public.admin_audit_log to authenticated;
create policy admin_audit_log_read on public.admin_audit_log for select to authenticated
  using ((select borrowbuddy_private.is_admin()));

create function borrowbuddy_private.require_admin()
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not borrowbuddy_private.is_admin() then
    raise exception 'Only system administrators can do this.' using errcode = '42501';
  end if;
end;
$$;

create function borrowbuddy_private.log_admin_action(p_action text, p_profile_id uuid, p_item_id uuid, p_details text)
returns void
language sql security definer
set search_path = ''
as $$
  insert into public.admin_audit_log (admin_id, action, target_profile_id, target_item_id, details)
  values ((select auth.uid()), p_action, p_profile_id, p_item_id, nullif(btrim(coalesce(p_details, '')), ''));
$$;

-- Accounts list with search, filter, and the numbers an administrator needs at a glance.
create function public.admin_list_accounts(
  p_search text default '', p_filter text default 'all', p_offset integer default 0, p_limit integer default 25
)
returns table (
  id uuid, full_name text, email text, student_id_number text, program text, role text,
  created_at timestamptz, last_sign_in_at timestamptz, suspended_at timestamptz, suspended_reason text,
  listing_count bigint, active_loans bigint, open_reports bigint, total_count bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  pattern text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform borrowbuddy_private.require_admin();
  return query
  with base as (
    select p.id, p.full_name, u.email::text as email, p.student_id_number, p.program, p.role,
      p.created_at, u.last_sign_in_at, p.suspended_at, p.suspended_reason
    from public.profiles p
    join auth.users u on u.id = p.id
    where (btrim(coalesce(p_search, '')) = ''
        or p.full_name ilike pattern or u.email ilike pattern or p.student_id_number ilike pattern)
      and case coalesce(p_filter, 'all')
        when 'students' then p.role = 'student' and p.suspended_at is null
        when 'admins' then p.role = 'admin'
        when 'suspended' then p.suspended_at is not null
        else true
      end
  )
  select b.id, b.full_name, b.email, b.student_id_number, b.program, b.role,
    b.created_at, b.last_sign_in_at, b.suspended_at, b.suspended_reason,
    (select count(*) from public.items i where i.owner_id = b.id and i.archived_at is null),
    (select count(*) from public.borrow_requests r where r.borrower_id = b.id and r.status = 'accepted'),
    (select count(*) from public.reports rp where rp.reported_user_id = b.id and rp.status = 'open'),
    count(*) over ()
  from base b
  order by b.created_at desc, b.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 25), 1), 100);
end;
$$;

-- Suspend or restore a student. Suspending cancels their pending requests and declines pending requests
-- for their items. Administrators cannot suspend themselves or another administrator.
create function public.admin_set_suspended(p_profile_id uuid, p_suspend boolean, p_reason text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  target public.profiles;
begin
  perform borrowbuddy_private.require_admin();
  select * into target from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if target.id = (select auth.uid()) then
    raise exception 'You cannot suspend your own account.' using errcode = '42501';
  end if;
  if target.role = 'admin' then
    raise exception 'Remove administrator access before suspending this account.' using errcode = '42501';
  end if;

  if p_suspend then
    update public.profiles
      set suspended_at = coalesce(suspended_at, now()), suspended_reason = nullif(btrim(coalesce(p_reason, '')), '')
      where id = p_profile_id;
    update public.borrow_requests set status = 'cancelled'
      where borrower_id = p_profile_id and status = 'pending';
    update public.borrow_requests set status = 'declined'
      where status = 'pending' and item_id in (select i.id from public.items i where i.owner_id = p_profile_id);
    perform borrowbuddy_private.log_admin_action('suspend_account', p_profile_id, null, p_reason);
  else
    update public.profiles set suspended_at = null, suspended_reason = null where id = p_profile_id;
    perform borrowbuddy_private.log_admin_action('restore_account', p_profile_id, null, p_reason);
  end if;
end;
$$;

create function public.admin_set_role(p_profile_id uuid, p_role text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  target public.profiles;
begin
  perform borrowbuddy_private.require_admin();
  if p_role not in ('student', 'admin') then
    raise exception 'Unknown role.' using errcode = '22023';
  end if;
  select * into target from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if target.id = (select auth.uid()) then
    raise exception 'You cannot change your own role.' using errcode = '42501';
  end if;
  if p_role = 'admin' and target.suspended_at is not null then
    raise exception 'Restore this account before making it an administrator.' using errcode = '42501';
  end if;
  update public.profiles set role = p_role where id = p_profile_id;
  perform borrowbuddy_private.log_admin_action(
    case when p_role = 'admin' then 'grant_admin' else 'revoke_admin' end, p_profile_id, null, null);
end;
$$;

-- Remove any listing (for example, one that breaks the rules) unless it is on loan.
create function public.admin_remove_listing(p_item_id uuid, p_reason text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  listing public.items;
begin
  perform borrowbuddy_private.require_admin();
  select * into listing from public.items where id = p_item_id for update;
  if not found then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.borrow_requests where item_id = p_item_id and status = 'accepted') then
    raise exception 'This item is on loan. Wait until it is returned before removing the listing.';
  end if;
  update public.borrow_requests set status = 'declined' where item_id = p_item_id and status = 'pending';
  update public.items set archived_at = coalesce(archived_at, now()), is_available = false where id = p_item_id;
  perform borrowbuddy_private.log_admin_action('remove_listing', listing.owner_id, p_item_id, p_reason);
end;
$$;

-- Keep report reviews in the audit log too.
create or replace function borrowbuddy_private.review_report(p_report_id uuid, p_status text, p_note text, p_remove_listing boolean)
returns public.reports
language plpgsql security definer
set search_path = ''
as $$
declare
  report public.reports;
begin
  perform borrowbuddy_private.require_admin();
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
  perform borrowbuddy_private.log_admin_action(
    case when p_status = 'open' then 'reopen_report' when p_remove_listing then 'resolve_report_remove_listing'
      else p_status || '_report' end,
    report.reported_user_id, report.item_id, p_note);
  return report;
end;
$$;

-- Headline numbers for the overview page.
create function public.admin_overview()
returns table (
  students bigint, admins bigint, suspended bigint, new_this_week bigint,
  active_listings bigint, on_loan bigint, overdue bigint, pending_requests bigint, open_reports bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform borrowbuddy_private.require_admin();
  return query select
    (select count(*) from public.profiles where role = 'student' and suspended_at is null),
    (select count(*) from public.profiles where role = 'admin'),
    (select count(*) from public.profiles where suspended_at is not null),
    (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    (select count(*) from public.items where archived_at is null and is_available),
    (select count(*) from public.borrow_requests where status = 'accepted'),
    (select count(*) from public.borrow_requests where status = 'accepted' and due_at < now()),
    (select count(*) from public.borrow_requests where status = 'pending'),
    (select count(*) from public.reports where status = 'open');
end;
$$;

create function public.admin_overdue_loans()
returns table (request_id uuid, item_id uuid, item_name text, borrower_id uuid, borrower_name text,
  owner_id uuid, owner_name text, due_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform borrowbuddy_private.require_admin();
  return query
  select r.id, i.id, i.name, r.borrower_id, b.full_name, i.owner_id, o.full_name, r.due_at
  from public.borrow_requests r
  join public.items i on i.id = r.item_id
  join public.profiles b on b.id = r.borrower_id
  join public.profiles o on o.id = i.owner_id
  where r.status = 'accepted' and r.due_at < now()
  order by r.due_at
  limit 50;
end;
$$;

-- Every listing (removed ones included) with its owner, for the Listings page.
create function public.admin_list_listings(
  p_search text default '', p_filter text default 'active', p_offset integer default 0, p_limit integer default 25
)
returns table (
  id uuid, name text, category text, image_path text, is_available boolean, archived_at timestamptz,
  created_at timestamptz, owner_id uuid, owner_name text, owner_suspended boolean, on_loan boolean,
  open_reports bigint, total_count bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  pattern text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform borrowbuddy_private.require_admin();
  return query
  with base as (
    select i.id, i.name, i.category, i.image_path, i.is_available, i.archived_at, i.created_at,
      i.owner_id, o.full_name as owner_name, o.suspended_at is not null as owner_suspended,
      exists (select 1 from public.borrow_requests r where r.item_id = i.id and r.status = 'accepted') as on_loan,
      (select count(*) from public.reports rp where rp.item_id = i.id and rp.status = 'open') as open_reports
    from public.items i
    join public.profiles o on o.id = i.owner_id
    where (btrim(coalesce(p_search, '')) = '' or i.name ilike pattern or o.full_name ilike pattern)
  )
  select b.id, b.name, b.category, b.image_path, b.is_available, b.archived_at, b.created_at,
    b.owner_id, b.owner_name, b.owner_suspended, b.on_loan, b.open_reports, count(*) over ()
  from base b
  where case coalesce(p_filter, 'active')
    when 'active' then b.archived_at is null
    when 'reported' then b.open_reports > 0
    when 'removed' then b.archived_at is not null
    else true
  end
  order by b.created_at desc, b.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 25), 1), 100);
end;
$$;

-- Recent admin actions with the names of the people involved.
create function public.admin_audit_entries(p_limit integer default 50)
returns table (id bigint, action text, details text, created_at timestamptz, admin_name text,
  target_profile_id uuid, target_name text, target_item_id uuid, item_name text)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform borrowbuddy_private.require_admin();
  return query
  select l.id, l.action, l.details, l.created_at, a.full_name, l.target_profile_id, t.full_name,
    l.target_item_id, i.name
  from public.admin_audit_log l
  left join public.profiles a on a.id = l.admin_id
  left join public.profiles t on t.id = l.target_profile_id
  left join public.items i on i.id = l.target_item_id
  order by l.created_at desc, l.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke execute on function
  public.admin_list_listings(text, text, integer, integer), public.admin_audit_entries(integer)
  from public, anon, authenticated;
grant execute on function
  public.admin_list_listings(text, text, integer, integer), public.admin_audit_entries(integer)
  to authenticated;

revoke execute on function
  borrowbuddy_private.is_suspended(uuid), public.my_account(), borrowbuddy_private.require_admin(),
  borrowbuddy_private.log_admin_action(text, uuid, uuid, text),
  public.admin_list_accounts(text, text, integer, integer), public.admin_set_suspended(uuid, boolean, text),
  public.admin_set_role(uuid, text), public.admin_remove_listing(uuid, text),
  public.admin_overview(), public.admin_overdue_loans()
  from public, anon, authenticated;
grant execute on function
  borrowbuddy_private.is_suspended(uuid), public.my_account(), borrowbuddy_private.require_admin(),
  public.admin_list_accounts(text, text, integer, integer), public.admin_set_suspended(uuid, boolean, text),
  public.admin_set_role(uuid, text), public.admin_remove_listing(uuid, text),
  public.admin_overview(), public.admin_overdue_loans()
  to authenticated;
