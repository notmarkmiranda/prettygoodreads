-- Opening someone else's book link.
--
-- A book page's address (/book/<id>) is private: other people's books don't
-- load. When someone signed in opens another person's book link anyway, the
-- app asks this function for a recommendation of that book and shows the
-- usual "add to your library" page for it. That page shows only what a
-- recommendation shows (title, author, cover, pages, ISBN, tags and the
-- owner's name), never progress, logs or dates.
--
-- It reuses the owner's newest recommendation of the book that has no note
-- (a note was written for whoever it was sent to), or creates one in the
-- owner's name. Adds are recorded on it as usual, so the owner sees
-- "added by" on their book.

create function reading.share_code_for_book(p_book uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_book reading.books;
  v_code text;
  v_name text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select * into v_book from reading.books b where b.id = p_book;
  -- Missing, or your own book (its page loads normally): nothing to share.
  if not found or v_book.user_id = v_uid then
    return null;
  end if;

  select r.code into v_code
  from reading.recommendations r
  where r.source_book_id = v_book.id and r.user_id = v_book.user_id and r.note is null
  order by r.created_at desc
  limit 1;
  if v_code is not null then
    return v_code;
  end if;

  select coalesce(
           (select s.display_name from reading.settings s where s.user_id = v_book.user_id),
           split_part((select u.email from auth.users u where u.id = v_book.user_id)::text, '@', 1)
         ) into v_name;
  v_code := replace(gen_random_uuid()::text, '-', '');
  insert into reading.recommendations
    (code, user_id, from_name, title, author, cover_url, total_pages, isbn,
     open_library_id, tags, source_book_id)
  values
    (v_code, v_book.user_id, left(coalesce(nullif(v_name, ''), 'Someone'), 60),
     left(v_book.title, 300), left(v_book.author, 300),
     case when char_length(v_book.cover_url) <= 1000 then v_book.cover_url end,
     v_book.total_pages,
     case when char_length(v_book.isbn) <= 20 then v_book.isbn end,
     left(v_book.open_library_id, 100), v_book.tags[1:30], v_book.id);
  return v_code;
end;
$$;

revoke all on function reading.share_code_for_book(uuid) from public, anon;
grant execute on function reading.share_code_for_book(uuid) to authenticated;
