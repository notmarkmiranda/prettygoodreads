-- Background cover matching (Edge Function reading-match-books).
--   match_requested_at  set when someone asks to find covers; cleared when no
--                       unchecked books remain. The app resumes the job on open
--                       while it's set, so a broken chain heals itself.
--   match_lock_until    short lease so only one batch runs per person at a time
--                       (the function takes it with a conditional update).
-- The queue itself is books with no cover and ol_checked_at null.
alter table reading.settings
  add column match_requested_at timestamptz,
  add column match_lock_until   timestamptz;

-- Finding pending work quickly for big libraries.
create index books_match_pending_idx on reading.books (user_id, created_at)
  where cover_url is null and ol_checked_at is null;
