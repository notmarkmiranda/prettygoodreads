-- Pretty Good Reads: everything lives in the isolated `reading` schema.
-- Shares a Supabase project with Family Journal: this migration touches nothing
-- outside `reading` except referencing auth.users and auth.uid().
--
-- Peel-off: pg_dump --schema=reading, restore elsewhere, remap user_id.

create schema if not exists reading;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table reading.books (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  title         text not null,
  author        text,
  cover_url     text,
  total_pages   int check (total_pages is null or total_pages > 0),  -- stats only
  external_id   text,               -- Open Library / Google Books ID
  status        text not null default 'reading'
                check (status in ('reading','finished','abandoned')),
  start_percent numeric(5,2) not null default 0
                check (start_percent between 0 and 100),
  started_on    date not null default current_date,  -- app always sends the local date
  finished_on   date,
  goal_type     text check (goal_type in ('date','pace')),
  goal_date     date,               -- e.g. started_on + 20
  goal_pace     numeric(5,2) check (goal_pace is null or goal_pace > 0),  -- % per day
  due_date      date,               -- library due date (hard deadline)
  created_at    timestamptz not null default now(),
  -- a goal type must come with its value
  constraint books_goal_consistent check (
    goal_type is null
    or (goal_type = 'date' and goal_date is not null)
    or (goal_type = 'pace' and goal_pace is not null)
  )
);

create table reading.logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  book_id    uuid not null references reading.books on delete cascade,
  logged_on  date not null default current_date,  -- app always sends the local date
  percent    numeric(5,2) not null check (percent between 0 and 100),
  created_at timestamptz not null default now()
);

create index logs_book_day_idx on reading.logs (book_id, logged_on);
create index logs_user_idx     on reading.logs (user_id);
create index books_user_idx    on reading.books (user_id, status);

-- ---------------------------------------------------------------------------
-- Row level security: every row belongs to exactly one user.
-- (select auth.uid()) is evaluated once per query rather than per row.
-- ---------------------------------------------------------------------------

alter table reading.books enable row level security;
alter table reading.logs  enable row level security;

create policy books_select on reading.books for select to authenticated
  using (user_id = (select auth.uid()));
create policy books_insert on reading.books for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy books_update on reading.books for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy books_delete on reading.books for delete to authenticated
  using (user_id = (select auth.uid()));

-- Logs must belong to the user AND point at one of the user's own books.
create policy logs_select on reading.logs for select to authenticated
  using (user_id = (select auth.uid()));
create policy logs_insert on reading.logs for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from reading.books b
                where b.id = book_id and b.user_id = (select auth.uid()))
  );
create policy logs_update on reading.logs for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from reading.books b
                where b.id = book_id and b.user_id = (select auth.uid()))
  );
create policy logs_delete on reading.logs for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Daily progress view: one row per book per logged day.
-- percent  = highest value logged that day
-- delta    = change from the previous logged day (or start_percent on day one)
-- pages    = round(delta / 100 * total_pages)
-- security_invoker so the caller's RLS applies.
-- ---------------------------------------------------------------------------

create view reading.daily_progress
with (security_invoker = true) as
with per_day as (
  select l.user_id, l.book_id, l.logged_on, max(l.percent) as percent
  from reading.logs l
  group by l.user_id, l.book_id, l.logged_on
)
select
  d.user_id,
  d.book_id,
  d.logged_on,
  d.percent,
  d.percent - coalesce(
    lag(d.percent) over (partition by d.book_id order by d.logged_on),
    b.start_percent
  ) as delta,
  round(
    (d.percent - coalesce(
      lag(d.percent) over (partition by d.book_id order by d.logged_on),
      b.start_percent
    )) / 100 * b.total_pages
  )::int as pages_read
from per_day d
join reading.books b on b.id = d.book_id;

-- ---------------------------------------------------------------------------
-- Auto-finish: keep books.status in sync with logs.
-- * any log at 100   -> finished, finished_on = first day it hit 100
-- * no log at 100    -> a 'finished' book reopens to 'reading'
--   (covers editing or deleting the 100% log)
-- 'abandoned' is left alone unless a log reaches 100.
-- Runs as the caller (security invoker), so RLS still applies.
-- ---------------------------------------------------------------------------

create function reading.sync_book_status()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  affected uuid[];
  bid uuid;
  first_done date;
begin
  if tg_op = 'DELETE' then
    affected := array[old.book_id];
  elsif tg_op = 'UPDATE' and new.book_id is distinct from old.book_id then
    affected := array[old.book_id, new.book_id];
  else
    affected := array[new.book_id];
  end if;

  foreach bid in array affected loop
    select min(l.logged_on) into first_done
    from reading.logs l
    where l.book_id = bid and l.percent >= 100;

    if first_done is not null then
      update reading.books
         set status = 'finished', finished_on = first_done
       where id = bid
         and (status <> 'finished' or finished_on is distinct from first_done);
    else
      update reading.books
         set status = 'reading', finished_on = null
       where id = bid and status = 'finished';
    end if;
  end loop;

  return null;
end;
$$;

create trigger logs_sync_book_status
after insert or update or delete on reading.logs
for each row execute function reading.sync_book_status();

-- ---------------------------------------------------------------------------
-- Grants: signed-in users only. Nothing for anon.
-- service_role is for the one-time local import script (bypasses RLS).
-- ---------------------------------------------------------------------------

revoke all on schema reading from public, anon;
revoke all on all tables in schema reading from public, anon;
revoke all on function reading.sync_book_status() from public, anon, authenticated;

grant usage on schema reading to authenticated, service_role;
grant select, insert, update, delete on reading.books, reading.logs to authenticated, service_role;
grant select on reading.daily_progress to authenticated, service_role;
