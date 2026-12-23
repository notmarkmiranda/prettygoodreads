-- Marks books whose finish date is a guess.
--
-- The Goodreads import uses the date a book was added when "Date Read" is
-- blank. Those dates are not real finishes, so Year in Pages, pace and the
-- agent's backtest leave flagged books out. The import sets the flag from now
-- on; Tyler's existing books are backfilled separately (bulk dates with 3 or
-- more imported finishes), by Mark, not in this migration.

alter table reading.books
  add column finished_on_estimated boolean not null default false;
