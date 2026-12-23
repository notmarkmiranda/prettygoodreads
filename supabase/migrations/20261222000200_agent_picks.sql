-- Saved next-book picks from the agent, and what the reader did with them.
--
-- The app saves each set of picks the agent returns, under the reader's own
-- sign-in; the agent never writes here. Rows power the "never suggest again"
-- rules, the stale-pick swap, and outcome feedback for evals (the app sends
-- unreported outcomes with its next agent request; feedback_sent_at marks them
-- done). Owner-only, like every reading table.

create table reading.agent_picks (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users on delete cascade,
  -- The three picks shown together share a set_id.
  set_id            uuid not null,
  position          smallint not null check (position between 1 and 3),
  trigger           text not null check (trigger in ('finished', 'weekly', 'ask', 'swap')),
  title             text not null check (length(title) between 1 and 500),
  author            text check (length(author) <= 300),
  total_pages       int check (total_pages > 0),
  open_library_id   text,
  isbn              text,
  cover_url         text,
  reason            text not null check (length(reason) between 1 and 1000),
  pace_note         text check (length(pace_note) <= 200),
  from_up_next      boolean not null default false,
  -- The book in the reader's library: the Up next book for from_up_next, or the
  -- copy created when the reader adds the pick.
  book_id           uuid references reading.books on delete set null,
  -- LangSmith run id of the run that made the pick, and the agent's version.
  trace_id          text not null,
  agent_version     text not null,
  shown_at          timestamptz not null default now(),
  outcome           text check (outcome in ('added', 'started', 'skipped', 'dismissed', 'swapped')),
  outcome_at        timestamptz,
  -- Set by the trigger below when the linked book is finished or abandoned.
  later_status      text check (later_status in ('finished', 'abandoned')),
  feedback_sent_at  timestamptz,
  unique (set_id, position)
);

create index agent_picks_user_shown_idx on reading.agent_picks (user_id, shown_at desc);
create index agent_picks_book_idx on reading.agent_picks (book_id) where book_id is not null;

alter table reading.agent_picks enable row level security;

create policy agent_picks_select on reading.agent_picks for select to authenticated
  using (user_id = (select auth.uid()));
create policy agent_picks_insert on reading.agent_picks for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (book_id is null or exists (
      select 1 from reading.books b where b.id = book_id and b.user_id = (select auth.uid())))
  );
create policy agent_picks_update on reading.agent_picks for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (book_id is null or exists (
      select 1 from reading.books b where b.id = book_id and b.user_id = (select auth.uid())))
  );
create policy agent_picks_delete on reading.agent_picks for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on reading.agent_picks from public, anon, authenticated;
grant select, insert, update, delete on reading.agent_picks to authenticated;

-- When a picked book is finished or abandoned, record it on the pick so the
-- outcome reaches LangSmith with the next agent request. Runs as the reader
-- (security invoker), so it can only touch their own picks.
create function reading.sync_pick_later_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('finished', 'abandoned') and new.status is distinct from old.status then
    update reading.agent_picks p
       set later_status = new.status, feedback_sent_at = null
     where p.book_id = new.id and p.user_id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger books_sync_pick_later_status
  after update of status on reading.books
  for each row execute function reading.sync_pick_later_status();

revoke all on function reading.sync_pick_later_status() from public, anon;
