-- Backfill ISBNs on books already imported from Goodreads, in one call.
-- Runs as the caller (security invoker), so RLS limits it to their own books.
-- Only fills empty ISBNs. Returns how many books were updated.
create function reading.set_isbns(p_rows jsonb)
returns int
language plpgsql
set search_path = ''
as $$
declare
  n int;
begin
  update reading.books b
     set isbn = x.isbn
    from jsonb_to_recordset(p_rows) as x(id uuid, isbn text)
   where b.id = x.id
     and b.isbn is null
     and x.isbn is not null
     and length(x.isbn) between 10 and 13;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function reading.set_isbns(jsonb) from public, anon;
grant execute on function reading.set_isbns(jsonb) to authenticated;
