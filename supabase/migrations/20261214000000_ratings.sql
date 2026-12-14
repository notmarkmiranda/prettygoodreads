-- Ratings: thumbs up, meh, or thumbs down on a book you read.
--
-- Each copy of a book (yours, Tyler's, a reread) has its own rating. Ratings
-- are public as totals: anyone signed in can see how many readers liked a
-- book, so they can decide whether to add it. Nobody can see who gave which
-- rating; your own rows stay private as before.

alter table reading.books
  add column rating text check (rating in ('up', 'meh', 'down'));

-- A loose "same book" key across libraries: title without subtitle or series,
-- and the author's last name, letters and digits only.
-- "Piranesi (Piranesi #1)" + "Susanna Clarke" -> "piranesi|clarke".
create function reading.book_key(p_title text, p_author text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(
    lower(regexp_replace(regexp_replace(coalesce(p_title, ''), '\s*[:(].*$', ''), '[^[:alnum:]]', '', 'g'))
    || '|' ||
    lower(regexp_replace(
      coalesce(substring(split_part(coalesce(p_author, ''), ',', 1) from '([^[:space:]]+)[[:space:]]*$'), ''),
      '[^[:alnum:]]', '', 'g')),
    '|')
$$;

create index books_rated_key_idx on reading.books (reading.book_key(title, author))
  where rating is not null;
create index books_rated_isbn_idx on reading.books (isbn) where rating is not null;

-- Rating totals for up to 50 books at once, for search results and book pages.
-- p_books: [{"isbn": ..., "work": "/works/OL..W", "ext": "google:...",
--            "title": ..., "author": ...}], any field optional.
-- Returns one row per input (by its 0-based index). A book matches on ISBN,
-- Open Library work, Google ID, or title + author last name. Each reader counts
-- once per book: their most recently finished rated copy.
create function reading.rating_counts(p_books jsonb)
returns table (idx int, up int, meh int, down int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_books) <> 'array' or jsonb_array_length(p_books) > 50 then
    raise exception 'Expected an array of at most 50 books' using errcode = '22023';
  end if;
  return query
    with q as (
      select (t.ord - 1)::int as i,
             nullif(t.e->>'isbn', '') as isbn,
             nullif(t.e->>'work', '') as work,
             nullif(t.e->>'ext', '') as ext,
             reading.book_key(t.e->>'title', t.e->>'author') as k
      from jsonb_array_elements(p_books) with ordinality as t(e, ord)
    ),
    hits as (
      select distinct on (q.i, b.user_id) q.i, b.rating
      from q
      join reading.books b on b.rating is not null and (
           (q.isbn is not null and b.isbn = q.isbn)
        or (q.work is not null and (b.open_library_id = q.work or b.external_id = q.work))
        or (q.ext is not null and q.ext like 'google:%' and b.external_id = q.ext)
        or (q.k is not null and reading.book_key(b.title, b.author) = q.k))
      order by q.i, b.user_id, b.finished_on desc nulls last, b.created_at desc
    )
    select q.i,
           (count(*) filter (where h.rating = 'up'))::int,
           (count(*) filter (where h.rating = 'meh'))::int,
           (count(*) filter (where h.rating = 'down'))::int
    from q left join hits h on h.i = q.i
    group by q.i
    order by q.i;
end;
$$;

revoke all on function reading.rating_counts(jsonb) from public, anon;
grant execute on function reading.rating_counts(jsonb) to authenticated;
revoke all on function reading.book_key(text, text) from public, anon;
grant execute on function reading.book_key(text, text) to authenticated, service_role;
