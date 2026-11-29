-- A wait in days is meaningless without "as of when"; store the expected date instead.
-- Manual entry: today + the wait Libby shows. A future sync: today + OverDrive's
-- estimated wait days, refreshed on each sync. The column was empty when replaced.
alter table reading.books drop column hold_estimated_days;
alter table reading.books add column hold_expected_on date;

comment on column reading.books.hold_expected_on is
  'Estimated date a library hold becomes available (today + estimated wait when last updated).';
