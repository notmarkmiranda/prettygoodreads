-- "Last seen" on the admin dashboard is the person's own last app open only.
--
-- admin_stats used to fall back to auth.users.last_sign_in_at for people with
-- no settings.last_seen_at yet. Spoof (the owner's act-as) signs in as the
-- person, which moves last_sign_in_at, so someone who never opened the app
-- showed the owner's visit as their last seen. Everyone who used the app before
-- last_seen_at existed has one by now, so the fallback goes: no last open shows
-- as "never". Same signature, so create or replace; grants are unchanged.

create or replace function reading.admin_stats()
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
    -- Last app open only. No fall back to the last sign-in: Spoof signs in as the
    -- person, so that time would show the admin's visit as theirs.
    (select s.last_seen_at from reading.settings s where s.user_id = u.id)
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
