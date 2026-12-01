-- Reading challenges, and rereads.
--
-- Rereads: "Read again" creates a new book row for the new read, linked to the
-- first read by reread_of. Each read keeps its own logs, start and finish, so
-- stats, goals and challenges count every read without special cases.
--
-- Challenges: a target over a period. Progress is never stored; the app works
-- it out from books and logs, so there's nothing to keep in sync.
--   kind 'books'     finished books in the period (optionally only those with a
--                    tag and/or recommended by someone)
--   kind 'pages'     pages read in the period
--   kind 'checklist' prompts (reading.challenge_prompts), each met by a rule or
--                    by a book you assign
-- Streaks need no table: they come from the log dates.

alter table reading.books
  add column reread_of uuid references reading.books on delete set null;

create index books_reread_of_idx on reading.books (reread_of) where reread_of is not null;

create table reading.challenges (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  kind        text not null check (kind in ('books', 'pages', 'checklist')),
  -- books/pages: how many; checklist: null (the prompts are the target)
  target      int check (target is null or target between 1 and 1000000),
  starts_on   date not null,
  ends_on     date not null,
  -- books only: count just these (both optional, both may be set)
  tag         text check (char_length(tag) <= 40),
  referred_by text check (char_length(referred_by) <= 200),
  created_at  timestamptz not null default now(),
  constraint challenges_period check (ends_on >= starts_on),
  constraint challenges_target check (
    (kind = 'checklist' and target is null) or (kind <> 'checklist' and target is not null)
  )
);

create index challenges_user_idx on reading.challenges (user_id, ends_on);

create table reading.challenge_prompts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users on delete cascade,
  challenge_id     uuid not null references reading.challenges on delete cascade,
  position         int not null default 0,
  text             text not null check (char_length(text) between 1 and 200),
  -- Optional rule that ticks the prompt off automatically (any one set):
  rule_min_pages   int check (rule_min_pages is null or rule_min_pages > 0),
  rule_tag         text check (char_length(rule_tag) <= 40),
  rule_referred_by text check (char_length(rule_referred_by) <= 200),
  -- Or a finished book you picked for it.
  book_id          uuid references reading.books on delete set null,
  created_at       timestamptz not null default now()
);

create index challenge_prompts_challenge_idx on reading.challenge_prompts (challenge_id, position);

alter table reading.challenges enable row level security;
alter table reading.challenge_prompts enable row level security;

create policy challenges_select on reading.challenges for select to authenticated
  using (user_id = (select auth.uid()));
create policy challenges_insert on reading.challenges for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy challenges_update on reading.challenges for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy challenges_delete on reading.challenges for delete to authenticated
  using (user_id = (select auth.uid()));

-- Prompts must belong to the user, sit in one of their challenges, and point
-- (if at all) at one of their own books.
create policy prompts_select on reading.challenge_prompts for select to authenticated
  using (user_id = (select auth.uid()));
create policy prompts_insert on reading.challenge_prompts for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from reading.challenges c
                where c.id = challenge_id and c.user_id = (select auth.uid()))
    and (book_id is null or exists (select 1 from reading.books b
                where b.id = book_id and b.user_id = (select auth.uid())))
  );
create policy prompts_update on reading.challenge_prompts for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from reading.challenges c
                where c.id = challenge_id and c.user_id = (select auth.uid()))
    and (book_id is null or exists (select 1 from reading.books b
                where b.id = book_id and b.user_id = (select auth.uid())))
  );
create policy prompts_delete on reading.challenge_prompts for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on reading.challenges, reading.challenge_prompts
  to authenticated, service_role;

-- View as (read-only, admin + consent), like admin_view_books.
create function reading.admin_view_challenges(p_user uuid)
returns setof reading.challenges
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  return query select * from reading.challenges c where c.user_id = p_user;
end;
$$;

create function reading.admin_view_challenge_prompts(p_user uuid)
returns setof reading.challenge_prompts
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  return query select * from reading.challenge_prompts p where p.user_id = p_user;
end;
$$;

revoke all on function
  reading.admin_view_challenges(uuid),
  reading.admin_view_challenge_prompts(uuid)
from public, anon;

grant execute on function
  reading.admin_view_challenges(uuid),
  reading.admin_view_challenge_prompts(uuid)
to authenticated;
