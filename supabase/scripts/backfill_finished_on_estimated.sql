-- One-time backfill for reading.books.finished_on_estimated (run by Mark in
-- the SQL editor after migration 20261222000100 is applied; not a migration).
--
-- Books imported from Goodreads before the flag existed got the date they were
-- added as their finish date when "Date Read" was blank, with no record of it.
-- Those show up as bulk dates: many imported finishes on one day (Tyler: 57 on
-- 2018-03-03, 7 on 2018-03-04). This flags every imported finish on a date
-- with 3 or more imported finishes for the same reader. Books finished in the
-- app are never touched. Safe to run more than once.

-- 1. Preview: which dates and how many books would be flagged.
select user_id, finished_on, count(*) as books
from reading.books
where status = 'finished'
  and external_id like 'goodreads:%'
  and not finished_on_estimated
group by user_id, finished_on
having count(*) >= 3
order by books desc;

-- 2. Flag them.
begin;

with bulk as (
  select user_id, finished_on
  from reading.books
  where status = 'finished' and external_id like 'goodreads:%'
  group by user_id, finished_on
  having count(*) >= 3
)
update reading.books b
   set finished_on_estimated = true
  from bulk
 where b.user_id = bulk.user_id
   and b.finished_on = bulk.finished_on
   and b.status = 'finished'
   and b.external_id like 'goodreads:%'
   and not b.finished_on_estimated;

-- Check the count before committing (Tyler: about 80 books), then:
commit;
