-- Admin dashboard: per-user usage counts for the app owner only.
--
-- Access is enforced here, not in the app: admin_stats() raises for anyone not
-- in reading.admins, including direct API calls. It returns counts only, never
-- book titles or reading details. Admins are added by user id outside of
-- migrations (ids differ per project); see README.

create table reading.admins (
  user_id    uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

alter table reading.admins enable row level security;

-- You can see your own row (so the app knows to show the Admin link); nobody can
-- read the list or add themselves.
create policy admins_select_self on reading.admins for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on reading.admins from public, anon, authenticated;
grant select on reading.admins to authenticated;

-- security definer: needs to count every user's rows, which RLS otherwise hides.
-- The admin check is the first statement; search_path is pinned.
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
  library_holds    boolean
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
    coalesce((select s.library_holds from reading.settings s where s.user_id = u.id), false)
  from auth.users u
  left join reading.books b on b.user_id = u.id
  -- Only people who use this app: they have books, settings, or are an admin.
  where exists (select 1 from reading.books x where x.user_id = u.id)
     or exists (select 1 from reading.settings x where x.user_id = u.id)
     or exists (select 1 from reading.admins x where x.user_id = u.id)
  group by u.id, u.email, u.created_at, u.last_sign_in_at
  order by u.created_at;
end;
$$;

revoke all on function reading.admin_stats() from public, anon;
grant execute on function reading.admin_stats() to authenticated;
