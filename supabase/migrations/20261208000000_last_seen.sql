-- "Last seen" on the admin dashboard.
--
-- auth.users.last_sign_in_at only changes when someone signs in, and sessions
-- last for weeks, so it goes stale. The app records its own last open in
-- settings.last_seen_at instead (at most every 15 minutes, never while the
-- admin is viewing someone), and admin_stats returns it, falling back to the
-- last sign-in for people who haven't opened the new version yet.

alter table reading.settings add column last_seen_at timestamptz;

-- Changing a function's result columns needs drop + create.
drop function reading.admin_stats();

create function reading.admin_stats()
returns table (
  user_id          uuid,
  email            text,
  joined_on        date,
  last_sign_in     timestamptz,
  books            bigint,
  reading          bigint,
  finished         bigint,
  up_next          bigint,
  abandoned        bigint,
  logs             bigint,
  last_log_on      date,
  days_logged_30d  bigint,
  pages_30d        numeric,
  library_holds    boolean,
  allow_admin_view boolean,
  last_seen        timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from reading.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    u.email::text,
    u.created_at::date,
    u.last_sign_in_at,
    count(distinct b.id),
    count(distinct b.id) filter (where b.status = 'reading'),
    count(distinct b.id) filter (where b.status = 'finished'),
    count(distinct b.id) filter (where b.status = 'up_next'),
    count(distinct b.id) filter (where b.status = 'abandoned'),
    (select count(*) from reading.logs l where l.user_id = u.id),
    (select max(l.logged_on) from reading.logs l where l.user_id = u.id),
    (select count(distinct l.logged_on) from reading.logs l
      where l.user_id = u.id and l.logged_on >= current_date - 30),
    (select coalesce(round(sum(d.pages)), 0) from reading.daily_progress d
      where d.user_id = u.id and d.logged_on >= current_date - 30),
    coalesce((select s.library_holds from reading.settings s where s.user_id = u.id), false),
    coalesce((select s.allow_admin_view from reading.settings s where s.user_id = u.id), false),
    -- Last app open; before the app recorded it, the last sign-in is the best we have.
    coalesce((select s.last_seen_at from reading.settings s where s.user_id = u.id), u.last_sign_in_at)
  from auth.users u
  left join reading.books b on b.user_id = u.id
  where exists (select 1 from reading.books x where x.user_id = u.id)
     or exists (select 1 from reading.settings x where x.user_id = u.id)
     or exists (select 1 from reading.admins x where x.user_id = u.id)
  group by u.id, u.email, u.created_at, u.last_sign_in_at
  order by u.created_at;
end;
$$;

revoke all on function reading.admin_stats() from public, anon;
grant execute on function reading.admin_stats() to authenticated;
