-- Tracks when each student last read each conversation, so unread counts can be shown.
create table public.listing_thread_reads (
  thread_id uuid not null references public.listing_threads(id),
  student_id uuid not null default auth.uid() references public.profiles(id),
  last_read_at timestamptz not null default now(),
  primary key (thread_id, student_id)
);

alter table public.listing_thread_reads enable row level security;
revoke all on public.listing_thread_reads from public, anon, authenticated;
grant select, insert, update on public.listing_thread_reads to authenticated;

create policy listing_thread_reads_own on public.listing_thread_reads
  for all to authenticated
  using (student_id = (select auth.uid()))
  with check (
    student_id = (select auth.uid())
    and exists (select 1 from public.listing_threads where id = thread_id)
  );

-- Existing conversations start out as read for both people, so nobody gets a flood of badges.
insert into public.listing_thread_reads (thread_id, student_id)
  select t.id, t.borrower_id from public.listing_threads t
  union
  select t.id, i.owner_id from public.listing_threads t join public.items i on i.id = t.item_id
on conflict do nothing;

create function public.mark_listing_thread_read(p_item_id uuid, p_borrower_id uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.listing_thread_reads (thread_id, student_id, last_read_at)
    select t.id, (select auth.uid()), now() from public.listing_threads t
    where t.item_id = p_item_id and t.borrower_id = p_borrower_id
  on conflict (thread_id, student_id) do update set last_read_at = excluded.last_read_at;
$$;

create function public.get_unread_message_counts()
returns table (item_id uuid, borrower_id uuid, unread bigint)
language sql stable
set search_path = ''
as $$
  select t.item_id, t.borrower_id, count(m.id)
  from public.listing_threads t
  join public.listing_messages m on m.thread_id = t.id
  left join public.listing_thread_reads r
    on r.thread_id = t.id and r.student_id = (select auth.uid())
  where m.sender_id <> (select auth.uid())
    and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
  group by t.item_id, t.borrower_id;
$$;

revoke execute on function public.mark_listing_thread_read(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.get_unread_message_counts() from public, anon, authenticated;
grant execute on function public.mark_listing_thread_read(uuid, uuid) to authenticated;
grant execute on function public.get_unread_message_counts() to authenticated;

-- Lets the browser receive new messages instantly (row-level security still applies).
do $$
begin
  alter publication supabase_realtime add table public.listing_messages;
exception when duplicate_object then null;
end $$;
