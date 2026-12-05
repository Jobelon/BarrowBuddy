-- Admin notes remain available to administrators through a role-checked RPC.
revoke select on public.reports from authenticated;
grant select (
  id, reporter_id, item_id, reported_user_id, reason, details, status,
  created_at, reviewed_at, reviewed_by
) on public.reports to authenticated;

create function public.admin_list_reports(p_status text)
returns setof public.reports
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform borrowbuddy_private.require_admin();
  return query select * from public.reports where status = p_status;
end;
$$;

revoke execute on function public.admin_list_reports(text) from public, anon, authenticated;
grant execute on function public.admin_list_reports(text) to authenticated;

-- Run for both admin suspension entry points while the profile row is locked.
create function borrowbuddy_private.prevent_suspending_active_lender()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.items i
    join public.borrow_requests r on r.item_id = i.id
    where i.owner_id = new.id and r.status = 'accepted'
  ) then
    raise exception 'This student has an item on loan. Record its return before deactivating their account.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger profiles_prevent_suspending_active_lender
  before update of suspended_at on public.profiles
  for each row when (old.suspended_at is null and new.suspended_at is not null)
  execute function borrowbuddy_private.prevent_suspending_active_lender();

-- Use the same profile row to serialize approvals and deactivations. A concurrent
-- deactivation can be waiting for this request row, so a busy profile requires a retry.
create function borrowbuddy_private.require_available_lender_for_loan()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  lender_suspended_at timestamptz;
begin
  select p.suspended_at into lender_suspended_at
  from public.profiles p
  join public.items i on i.owner_id = p.id
  where i.id = new.item_id
  for share of p nowait;
  if lender_suspended_at is not null then
    raise exception 'This item owner is deactivated.' using errcode = '23514';
  end if;
  return new;
exception when lock_not_available then
  raise exception 'This account is being updated. Try approving the request again.' using errcode = '55P03';
end;
$$;

create trigger borrow_requests_require_available_lender
  before insert or update of status on public.borrow_requests
  for each row when (new.status = 'accepted')
  execute function borrowbuddy_private.require_available_lender_for_loan();

revoke execute on function borrowbuddy_private.prevent_suspending_active_lender(),
  borrowbuddy_private.require_available_lender_for_loan() from public, anon, authenticated;
