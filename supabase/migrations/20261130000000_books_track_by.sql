-- Per-book choice of how progress is entered: as a percent (default) or a page number.
-- Logs are always stored as a percent; the app converts pages using total_pages.
alter table reading.books
  add column track_by text not null default 'percent'
    check (track_by in ('percent', 'pages'));

-- Page tracking needs a page count to convert from.
alter table reading.books
  add constraint books_pages_need_total
    check (track_by <> 'pages' or total_pages is not null);
