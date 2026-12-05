-- Formal warnings let administrators respond to rule violations without suspending an account.
-- Students can read only their own warnings; every action is also recorded in the admin audit log.
create table public.admin_warnings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  issued_by uuid references public.profiles(id) on delete set null,
  report_id uuid references public.reports(id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz
);

create index admin_warnings_student_idx on public.admin_warnings (student_id, created_at desc);
alter table public.admin_warnings enable row level security;
revoke all on public.admin_warnings from public, anon, authenticated;
grant select on public.admin_warnings to authenticated;
create policy admin_warnings_read on public.admin_warnings for select to authenticated
  using (((student_id = (select auth.uid())) and (select borrowbuddy_private.is_verified_student()))
    or (select borrowbuddy_private.is_admin()));

create function public.admin_issue_warning(p_profile_id uuid, p_reason text, p_report_id uuid default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  target public.profiles;
  incident public.reports;
  subject_id uuid;
  item_id uuid;
  warning text := btrim(coalesce(p_reason, ''));
begin
  perform borrowbuddy_private.require_admin();
  if char_length(warning) not between 1 and 500 then
    raise exception 'A warning must be 1 to 500 characters.' using errcode = '22023';
  end if;
  if p_report_id is not null then
    select * into incident from public.reports where id = p_report_id for update;
    if not found or incident.status <> 'open' then
      raise exception 'This report is not open.' using errcode = '22023';
    end if;
    subject_id := coalesce(incident.reported_user_id,
      (select owner_id from public.items where id = incident.item_id));
    if subject_id is distinct from p_profile_id then
      raise exception 'The report does not concern this student.' using errcode = '42501';
    end if;
    item_id := incident.item_id;
  end if;

  select * into target from public.profiles where id = p_profile_id for update;
  if not found or target.role <> 'student' then
    raise exception 'Only student accounts can receive warnings.' using errcode = '42501';
  end if;

  insert into public.admin_warnings (student_id, issued_by, report_id, reason)
    values (p_profile_id, (select auth.uid()), p_report_id, warning);
  perform borrowbuddy_private.log_admin_action('warn_account', p_profile_id, item_id, warning);
end;
$$;

-- Resolve an open report and warn or suspend the reported student in one transaction.
create function public.admin_action_on_report(p_report_id uuid, p_action text, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  incident public.reports;
  subject_id uuid;
  reason text := btrim(coalesce(p_reason, ''));
begin
  perform borrowbuddy_private.require_admin();
  if p_action is null or p_action not in ('warn', 'suspend') or char_length(reason) not between 1 and 500 then
    raise exception 'Choose warn or suspend and give a reason of 1 to 500 characters.' using errcode = '22023';
  end if;
  select * into incident from public.reports where id = p_report_id for update;
  if not found or incident.status <> 'open' then
    raise exception 'This report is not open.' using errcode = '22023';
  end if;
  subject_id := coalesce(incident.reported_user_id,
    (select owner_id from public.items where id = incident.item_id));
  if subject_id is null then
    raise exception 'The reported student no longer exists.' using errcode = 'P0002';
  end if;

  if p_action = 'warn' then
    perform public.admin_issue_warning(subject_id, reason, p_report_id);
  else
    perform public.admin_set_suspended(subject_id, true, reason);
  end if;
  perform borrowbuddy_private.review_report(p_report_id, 'resolved', reason, false);
end;
$$;

create function public.acknowledge_admin_warning(p_warning_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.admin_warnings set acknowledged_at = now()
  where id = p_warning_id and student_id = (select auth.uid()) and acknowledged_at is null;
  if not found then
    raise exception 'Warning not found or already acknowledged.' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.admin_issue_warning(uuid, text, uuid),
  public.admin_action_on_report(uuid, text, text), public.acknowledge_admin_warning(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_issue_warning(uuid, text, uuid),
  public.admin_action_on_report(uuid, text, text), public.acknowledge_admin_warning(uuid)
  to authenticated;
