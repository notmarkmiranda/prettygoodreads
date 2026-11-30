-- Up next shelf: books you plan to read, including library holds.
--
-- The hold_* and library_title_id columns are shaped so a future OverDrive/Libby
-- integration can fill them in place of manual entry:
--   hold_status        <- hold "ready to borrow" vs still waiting
--   hold_placed_on     <- hold placed date
--   hold_estimated_days<- OverDrive's estimated wait (days); replaced by
--                         hold_expected_on in the next migration
--   hold_position      <- your place in the holds queue
--   library_title_id   <- OverDrive title/reserve ID, to match synced holds to books
-- Nothing reads these outside up-next books today.

alter table reading.books drop constraint books_status_check;
alter table reading.books
  add constraint books_status_check
    check (status in ('up_next', 'reading', 'finished', 'abandoned'));

alter table reading.books
  add column hold_status         text check (hold_status in ('waiting', 'ready')),
  add column hold_placed_on      date,
  add column hold_estimated_days int  check (hold_estimated_days is null or hold_estimated_days >= 0),
  add column hold_position       int  check (hold_position is null or hold_position > 0),
  add column library_title_id    text;

-- For an up-next book, started_on is a placeholder until "Start reading" sets it.
comment on column reading.books.started_on is
  'Date reading began. For up_next books, a placeholder replaced when reading starts.';
comment on column reading.books.library_title_id is
  'Library lending ID (e.g. OverDrive reserve ID) for matching synced holds/loans. Reserved for integration.';
