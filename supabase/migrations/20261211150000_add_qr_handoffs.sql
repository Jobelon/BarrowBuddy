-- QR handoffs: at pickup the owner shows a code and the borrower scans it; at return the borrower
-- shows a code and the owner scans it. Each code works once, for 10 minutes, and only for the other
-- student on that loan. A 6-digit code can be typed instead of scanning, with 5 tries per code.

alter table public.borrow_requests add column picked_up_at timestamptz;

comment on column public.borrow_requests.picked_up_at is
  'When the borrower confirmed pickup by scanning or typing the owner''s handoff code.';

create table borrowbuddy_private.handoff_codes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.borrow_requests(id) on delete cascade,
  kind text not null check (kind in ('pickup', 'return')),
  token text not null unique,
  code text not null check (code ~ '^[0-9]{6}$'),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  failed_attempts integer not null default 0
);

create index handoff_codes_active_idx on borrowbuddy_private.handoff_codes (request_id, kind) where used_at is null;

alter table borrowbuddy_private.handoff_codes enable row level security;
revoke all on borrowbuddy_private.handoff_codes from public, anon, authenticated;

-- The owner (pickup) or the borrower (return) creates a fresh code. Older unused codes stop working.
create function public.create_handoff_code(p_request_id uuid, p_kind text)
returns table (token text, code text, expires_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  loan record;
  new_token text := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
  digits bytea := extensions.gen_random_bytes(3);
  new_code text;
  new_expiry timestamptz := now() + interval '10 minutes';
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('pickup', 'return') then
    raise exception 'Unknown handoff.' using errcode = '22023';
  end if;

  select r.status, r.borrower_id, r.picked_up_at, i.owner_id into loan
  from public.borrow_requests r
  join public.items i on i.id = r.item_id
  where r.id = p_request_id
  for update of r;
  if not found then
    raise exception 'Borrow request not found.' using errcode = 'P0002';
  end if;
  if loan.status <> 'accepted' then
    raise exception 'Handoff codes are only for approved loans.' using errcode = '22023';
  end if;
  if p_kind = 'pickup' then
    if loan.owner_id <> (select auth.uid()) then
      raise exception 'Only the owner shows the pickup code.' using errcode = '42501';
    end if;
    if loan.picked_up_at is not null then
      raise exception 'This item was already picked up.' using errcode = '22023';
    end if;
  elsif loan.borrower_id <> (select auth.uid()) then
    raise exception 'Only the borrower shows the return code.' using errcode = '42501';
  end if;

  delete from borrowbuddy_private.handoff_codes h
  where h.request_id = p_request_id and h.kind = p_kind and h.used_at is null;

  new_code := lpad(((get_byte(digits, 0) * 65536 + get_byte(digits, 1) * 256 + get_byte(digits, 2)) % 1000000)::text, 6, '0');
  insert into borrowbuddy_private.handoff_codes (request_id, kind, token, code, created_by, expires_at)
  values (p_request_id, p_kind, new_token, new_code, (select auth.uid()), new_expiry);

  return query select new_token, new_code, new_expiry;
end;
$$;

-- What a scanned link is for, so the scanner can check before confirming.
create function public.peek_handoff(p_token text)
returns table (kind text, request_id uuid, item_name text, other_name text, expires_at timestamptz, used boolean)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  handoff borrowbuddy_private.handoff_codes;
  loan record;
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;
  select * into handoff from borrowbuddy_private.handoff_codes h where h.token = p_token;
  if not found then
    raise exception 'This code isn’t valid. Ask for a new one.' using errcode = 'P0002';
  end if;
  select r.borrower_id, i.owner_id, i.name into loan
  from public.borrow_requests r join public.items i on i.id = r.item_id
  where r.id = handoff.request_id;
  if (handoff.kind = 'pickup' and loan.borrower_id <> (select auth.uid()))
    or (handoff.kind = 'return' and loan.owner_id <> (select auth.uid())) then
    raise exception 'This code is for the other student on this loan.' using errcode = '42501';
  end if;
  return query select handoff.kind, handoff.request_id, loan.name,
    (select p.full_name from public.profiles p where p.id = handoff.created_by),
    handoff.expires_at, handoff.used_at is not null;
end;
$$;

-- Confirm a handoff by scanned token, or by the loan and its typed 6-digit code.
-- Expected problems come back as ok = false with a message, so a wrong typed code still counts.
create function public.confirm_handoff(p_token text default null, p_request_id uuid default null, p_code text default null)
returns table (ok boolean, message text, kind text, request_id uuid, item_id uuid, borrower_id uuid, item_name text)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  handoff borrowbuddy_private.handoff_codes;
  loan record;
  actor uuid := (select auth.uid());
  scanner_kind text;
begin
  if not borrowbuddy_private.is_verified_student() then
    raise exception 'A verified CIT email is required.' using errcode = '42501';
  end if;

  if p_token is not null then
    select * into handoff from borrowbuddy_private.handoff_codes h where h.token = p_token for update;
  else
    select case when r.borrower_id = actor then 'pickup' when i.owner_id = actor then 'return' end into scanner_kind
    from public.borrow_requests r join public.items i on i.id = r.item_id where r.id = p_request_id;
    select * into handoff from borrowbuddy_private.handoff_codes h
    where h.request_id = p_request_id and h.kind = scanner_kind and h.used_at is null
    order by h.created_at desc limit 1
    for update;
  end if;
  if not found then
    return query select false, 'No active code for this loan. Ask them to show a new one.', null::text, null::uuid, null::uuid, null::uuid, null::text;
    return;
  end if;

  select r.status, r.borrower_id, r.picked_up_at, r.item_id, i.owner_id, i.name into loan
  from public.borrow_requests r join public.items i on i.id = r.item_id
  where r.id = handoff.request_id
  for update of r;

  if (handoff.kind = 'pickup' and loan.borrower_id <> actor) or (handoff.kind = 'return' and loan.owner_id <> actor) then
    return query select false, 'This code is for the other student on this loan.', handoff.kind, handoff.request_id, null::uuid, null::uuid, null::text;
    return;
  end if;
  if handoff.used_at is not null then
    return query select false, 'This code was already used.', handoff.kind, handoff.request_id, null::uuid, null::uuid, null::text;
    return;
  end if;
  if handoff.expires_at <= now() then
    return query select false, 'This code expired. Ask for a new one.', handoff.kind, handoff.request_id, null::uuid, null::uuid, null::text;
    return;
  end if;
  if p_token is null and handoff.code is distinct from btrim(coalesce(p_code, '')) then
    update borrowbuddy_private.handoff_codes h
    set failed_attempts = h.failed_attempts + 1,
        used_at = case when h.failed_attempts + 1 >= 5 then now() else null end
    where h.id = handoff.id;
    return query select false,
      case when handoff.failed_attempts + 1 >= 5 then 'Too many wrong tries. Ask for a new code.'
        else 'That code doesn’t match. Check it and try again.' end,
      handoff.kind, handoff.request_id, null::uuid, null::uuid, null::text;
    return;
  end if;
  if loan.status <> 'accepted' then
    return query select false, 'This loan isn’t active any more.', handoff.kind, handoff.request_id, null::uuid, null::uuid, null::text;
    return;
  end if;

  if handoff.kind = 'pickup' then
    if loan.picked_up_at is not null then
      return query select false, 'This item was already picked up.', handoff.kind, handoff.request_id, null::uuid, null::uuid, null::text;
      return;
    end if;
    update public.borrow_requests r set picked_up_at = now() where r.id = handoff.request_id;
  else
    perform borrowbuddy_private.update_borrow_request(handoff.request_id, 'return');
  end if;
  update borrowbuddy_private.handoff_codes h set used_at = now() where h.id = handoff.id;

  return query select true,
    case when handoff.kind = 'pickup' then 'Pickup confirmed.' else 'Return confirmed.' end,
    handoff.kind, handoff.request_id, loan.item_id, loan.borrower_id, loan.name;
end;
$$;

revoke execute on function public.create_handoff_code(uuid, text), public.peek_handoff(text),
  public.confirm_handoff(text, uuid, text) from public, anon, authenticated;
grant execute on function public.create_handoff_code(uuid, text), public.peek_handoff(text),
  public.confirm_handoff(text, uuid, text) to authenticated;
