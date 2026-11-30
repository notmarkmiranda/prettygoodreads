-- Read-only "View as" for the app admin, with the user's consent.
--
-- A user opts in with settings.allow_admin_view (off by default; a switch in
-- Settings). The admin then reads that user's books, logs and progress through
-- the security definer functions below, which check both conditions first.
-- There are no write functions: viewing can't change anyone's data, and the
-- normal owner-only RLS on every table is unchanged.

alter table reading.settings
  add column allow_admin_view boolean not null default false,
  -- When the admin last opened View as for this user; shown to them in Settings.
  add column admin_viewed_at timestamptz;

-- Caller is an admin and the target has opted in.
create function reading.admin_can_view(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from reading.admins a where a.user_id = (select auth.uid()))
     and exists (select 1 from reading.settings s
                 where s.user_id = p_user and s.allow_admin_view);
$$;

create function reading.admin_view_check(p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not reading.admin_can_view(p_user) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
end;
$$;

-- Start viewing: checks access and records the time for the user to see.
create function reading.admin_view_start(p_user uuid)
returns table (library_holds boolean, loan_days integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  update reading.settings s set admin_viewed_at = now() where s.user_id = p_user;
  return query
    select s.library_holds, s.loan_days from reading.settings s where s.user_id = p_user;
end;
$$;

-- Read-only copies of what the app reads. Set-returning, so the app can still
-- filter, order and page them like the tables (PostgREST applies those).
create function reading.admin_view_books(p_user uuid)
returns setof reading.books
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  return query select * from reading.books b where b.user_id = p_user;
end;
$$;

create function reading.admin_view_logs(p_user uuid)
returns setof reading.logs
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  return query select * from reading.logs l where l.user_id = p_user;
end;
$$;

create function reading.admin_view_progress(p_user uuid)
returns setof reading.daily_progress
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  return query select * from reading.daily_progress d where d.user_id = p_user;
end;
$$;

revoke all on function
  reading.admin_can_view(uuid),
  reading.admin_view_check(uuid),
  reading.admin_view_start(uuid),
  reading.admin_view_books(uuid),
  reading.admin_view_logs(uuid),
  reading.admin_view_progress(uuid)
from public, anon;

grant execute on function
  reading.admin_view_start(uuid),
  reading.admin_view_books(uuid),
  reading.admin_view_logs(uuid),
  reading.admin_view_progress(uuid)
to authenticated;

-- admin_stats gains allow_admin_view so the dashboard can offer View as.
-- (Changing a function's result columns needs drop + create.)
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
  allow_admin_view boolean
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
    coalesce((select s.allow_admin_view from reading.settings s where s.user_id = u.id), false)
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
