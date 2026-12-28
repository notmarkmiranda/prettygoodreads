-- Book club discussions (Discuss): one saved conversation per reader per book.
--
-- The app saves the messages under the reader's own sign-in; the agent only
-- reads them (MCP get_discussions) and never writes. messages is a JSON array
-- of { role: 'reader' | 'agent', text, at, questions?, traceId? }, oldest first.
-- Owner-only, like every reading table.

create table reading.discussions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  book_id     uuid not null references reading.books on delete cascade,
  messages    jsonb not null default '[]'::jsonb
                check (jsonb_typeof(messages) = 'array' and jsonb_array_length(messages) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, book_id)
);

create index discussions_user_updated_idx on reading.discussions (user_id, updated_at desc);
create index discussions_book_idx on reading.discussions (book_id);

alter table reading.discussions enable row level security;

create policy discussions_select on reading.discussions for select to authenticated
  using (user_id = (select auth.uid()));
create policy discussions_insert on reading.discussions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from reading.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );
create policy discussions_update on reading.discussions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from reading.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );
create policy discussions_delete on reading.discussions for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on reading.discussions from public, anon, authenticated;
grant select, insert, update, delete on reading.discussions to authenticated;
