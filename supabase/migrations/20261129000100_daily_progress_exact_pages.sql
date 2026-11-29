-- Add an unrounded `pages` column to reading.daily_progress.
-- Stats must sum exact pages and round once at the end (as the old sheet did);
-- summing the per-day rounded `pages_read` drifts by a few pages per book.
-- Adding a trailing column is allowed by create or replace view.

create or replace view reading.daily_progress
with (security_invoker = true) as
with per_day as (
  select l.user_id, l.book_id, l.logged_on, max(l.percent) as percent
  from reading.logs l
  group by l.user_id, l.book_id, l.logged_on
),
deltas as (
  select
    d.user_id,
    d.book_id,
    d.logged_on,
    d.percent,
    d.percent - coalesce(
      lag(d.percent) over (partition by d.book_id order by d.logged_on),
      b.start_percent
    ) as delta,
    b.total_pages
  from per_day d
  join reading.books b on b.id = d.book_id
)
select
  user_id,
  book_id,
  logged_on,
  percent,
  delta,
  round(delta / 100 * total_pages)::int as pages_read,  -- for display per day
  delta / 100 * total_pages             as pages        -- exact; sum this for totals
from deltas;
