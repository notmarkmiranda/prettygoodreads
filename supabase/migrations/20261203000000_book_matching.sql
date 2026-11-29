-- Matching books to Open Library (covers, page counts).
--   isbn             saved by the Goodreads import; lets matching look a book up exactly
--   open_library_id  the matched Open Library work (kept apart from external_id, which
--                    holds the Goodreads ID used to skip duplicates on re-import)
--   ol_checked_at    when matching last tried this book, so a rerun resumes instead of
--                    retrying books it couldn't match confidently
alter table reading.books
  add column isbn            text,
  add column open_library_id text,
  add column ol_checked_at   timestamptz;
