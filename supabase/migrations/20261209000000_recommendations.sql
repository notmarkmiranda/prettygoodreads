-- Recommending a book to someone with a link.
--
-- A recommendation is a snapshot of the book (title, author, cover, pages,
-- ISBN, tags) plus an optional note and the sharer's name, behind a long
-- random code. Anyone signed in who has the code can read that one
-- recommendation and add the book to their own library; nobody can list
-- recommendations or see the sharer's library. Each add is recorded once per
-- person, with their name, so the sharer can see who added it. Opening the
-- link without adding leaves no trace.

alter table reading.settings
  add column display_name text check (char_length(display_name) between 1 and 60);

create table reading.recommendations (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (char_length(code) between 16 and 64),
  user_id         uuid not null default auth.uid() references auth.users on delete cascade,
  from_name       text not null check (char_length(from_name) between 1 and 60),
  note            text check (char_length(note) <= 500),
  -- The snapshot (never changes when the sharer edits their copy):
  title           text not null check (char_length(title) between 1 and 300),
  author          text check (char_length(author) <= 300),
  cover_url       text check (char_length(cover_url) <= 1000),
  total_pages     int check (total_pages is null or total_pages > 0),
  isbn            text check (char_length(isbn) <= 20),
  open_library_id text check (char_length(open_library_id) <= 100),
  tags            text[] not null default '{}' check (cardinality(tags) <= 30),
  -- The sharer's book it came from (for "added by" on that book's page).
  source_book_id  uuid references reading.books on delete set null,
  created_at      timestamptz not null default now()
);

create index recommendations_source_idx on reading.recommendations (source_book_id);
create index recommendations_user_idx on reading.recommendations (user_id);

create table reading.recommendation_adds (
  id                uuid primary key default gen_random_uuid(),
  recommendation_id uuid not null references reading.recommendations on delete cascade,
  user_id           uuid not null references auth.users on delete cascade,
  -- The adder's name as the sharer sees it (their display name, or their
  -- email before the @ if they haven't set one).
  adder_name        text not null,
  book_id           uuid references reading.books on delete set null,
  created_at        timestamptz not null default now(),
  unique (recommendation_id, user_id)
);

create index recommendation_adds_user_idx on reading.recommendation_adds (user_id);
create index recommendation_adds_book_idx on reading.recommendation_adds (book_id);

alter table reading.recommendations enable row level security;
alter table reading.recommendation_adds enable row level security;

-- Your own recommendations: create, see, delete. Others reach one only by its
-- code, through get_recommendation().
create policy recommendations_select on reading.recommendations for select to authenticated
  using (user_id = (select auth.uid()));
create policy recommendations_insert on reading.recommendations for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (source_book_id is null or exists (select 1 from reading.books b
         where b.id = source_book_id and b.user_id = (select auth.uid())))
  );
create policy recommendations_delete on reading.recommendations for delete to authenticated
  using (user_id = (select auth.uid()));

-- Adds: the sharer sees the adds on their recommendations, and you see your
-- own. They're only written through add_recommendation().
create policy adds_select on reading.recommendation_adds for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from reading.recommendations r
               where r.id = recommendation_id and r.user_id = (select auth.uid()))
  );

grant select, insert, delete on reading.recommendations to authenticated, service_role;
grant select on reading.recommendation_adds to authenticated, service_role;

-- One recommendation by its code, for anyone signed in. No user id is exposed.
create function reading.get_recommendation(p_code text)
returns table (
  code            text,
  from_name       text,
  note            text,
  title           text,
  author          text,
  cover_url       text,
  total_pages     int,
  isbn            text,
  open_library_id text,
  tags            text[],
  is_mine         boolean,
  added_book_id   uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return query
    select r.code, r.from_name, r.note, r.title, r.author, r.cover_url, r.total_pages,
           r.isbn, r.open_library_id, r.tags,
           r.user_id = (select auth.uid()),
           (select a.book_id from reading.recommendation_adds a
             where a.recommendation_id = r.id and a.user_id = (select auth.uid()))
    from reading.recommendations r
    where r.code = p_code;
end;
$$;

-- Record that you added a recommended book (created in your library by the
-- app). The book must be yours; adding twice keeps the first record.
create function reading.add_recommendation(p_code text, p_book uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rec reading.recommendations;
  v_name text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select * into v_rec from reading.recommendations r where r.code = p_code;
  if not found then
    raise exception 'Recommendation not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from reading.books b where b.id = p_book and b.user_id = v_uid) then
    raise exception 'Not your book' using errcode = '42501';
  end if;
  if v_rec.user_id = v_uid then
    return; -- adding your own recommendation records nothing
  end if;
  select coalesce(
           (select s.display_name from reading.settings s where s.user_id = v_uid),
           split_part((select u.email from auth.users u where u.id = v_uid)::text, '@', 1)
         ) into v_name;
  insert into reading.recommendation_adds (recommendation_id, user_id, adder_name, book_id)
  values (v_rec.id, v_uid, coalesce(nullif(v_name, ''), 'Someone'), p_book)
  on conflict (recommendation_id, user_id) do nothing;
end;
$$;

revoke all on function
  reading.get_recommendation(text),
  reading.add_recommendation(text, uuid)
from public, anon;

grant execute on function
  reading.get_recommendation(text),
  reading.add_recommendation(text, uuid)
to authenticated;
