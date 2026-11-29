-- Up next priority order, and per-user settings (library holds feature flag).

-- ---------------------------------------------------------------------------
-- Priority order: up_next_rank is 1..n per user among up_next books, no gaps.
-- Other statuses have a null rank.
-- ---------------------------------------------------------------------------

alter table reading.books
  add column up_next_rank int check (up_next_rank is null or up_next_rank > 0);

create index books_up_next_rank_idx on reading.books (user_id, up_next_rank)
  where status = 'up_next';

-- Backfill: existing up-next books in the order they were added.
update reading.books b
   set up_next_rank = r.rn
  from (
    select id, row_number() over (partition by user_id order by created_at, id) as rn
    from reading.books where status = 'up_next'
  ) r
 where b.id = r.id;

-- New up-next books go to the bottom; books leaving up_next drop their rank
-- and the rest close the gap. pg_trigger_depth guards the renumber's own updates.
create function reading.maintain_up_next_rank()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'up_next' and new.up_next_rank is null then
      select coalesce(max(up_next_rank), 0) + 1 into new.up_next_rank
      from reading.books where user_id = new.user_id and status = 'up_next';
    elsif new.status <> 'up_next' then
      new.up_next_rank := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status <> 'up_next' then
      new.up_next_rank := null;
    elsif old.status <> 'up_next' and new.up_next_rank is null then
      select coalesce(max(up_next_rank), 0) + 1 into new.up_next_rank
      from reading.books where user_id = new.user_id and status = 'up_next';
    end if;
    return new;
  end if;

  return old;
end;
$$;

create function reading.compact_up_next_after()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if old.status = 'up_next' and (tg_op = 'DELETE' or new.status <> 'up_next') then
    -- Close the gap: renumber this user's up-next books 1..n in their current order.
    update reading.books b
       set up_next_rank = r.rn
      from (
        select id, row_number() over (order by up_next_rank nulls last, created_at, id) as rn
        from reading.books
        where user_id = old.user_id and status = 'up_next'
      ) r
     where b.id = r.id and b.up_next_rank is distinct from r.rn;
  end if;
  return null;
end;
$$;

create trigger books_up_next_rank_before
before insert or update of status on reading.books
for each row execute function reading.maintain_up_next_rank();

create trigger books_up_next_rank_after
after update of status or delete on reading.books
for each row execute function reading.compact_up_next_after();

-- Move one up-next book to a rank (null = bottom); others shift to make room.
-- Out-of-range ranks clamp to 1..n. Returns the rank it landed on.
-- security invoker: RLS limits it to the caller's own books.
create function reading.place_up_next(p_book uuid, p_rank int default null)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid;
  v_old int;
  v_n int;
  v_target int;
begin
  select user_id, up_next_rank into v_user, v_old
  from reading.books
  where id = p_book and status = 'up_next'
  for update;

  if v_user is null then
    raise exception 'Not an Up next book' using errcode = 'P0002';
  end if;

  select count(*) into v_n from reading.books where user_id = v_user and status = 'up_next';
  v_target := greatest(1, least(coalesce(p_rank, v_n), v_n));

  if v_old is null then
    v_old := v_n + 1; -- treat as below the list
  end if;

  if v_target < v_old then
    update reading.books set up_next_rank = up_next_rank + 1
     where user_id = v_user and status = 'up_next' and id <> p_book
       and up_next_rank >= v_target and up_next_rank < v_old;
  elsif v_target > v_old then
    update reading.books set up_next_rank = up_next_rank - 1
     where user_id = v_user and status = 'up_next' and id <> p_book
       and up_next_rank > v_old and up_next_rank <= v_target;
  end if;

  update reading.books set up_next_rank = v_target where id = p_book;
  return v_target;
end;
$$;

revoke all on function reading.maintain_up_next_rank() from public, anon, authenticated;
revoke all on function reading.compact_up_next_after() from public, anon, authenticated;
revoke all on function reading.place_up_next(uuid, int) from public, anon;
grant execute on function reading.place_up_next(uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Per-user settings. library_holds is the feature flag for all library-hold
-- (Libby/OverDrive) features; off by default so other users don't see them.
-- ---------------------------------------------------------------------------

create table reading.settings (
  user_id       uuid primary key default auth.uid() references auth.users on delete cascade,
  library_holds boolean not null default false,
  loan_days     int not null default 21 check (loan_days between 1 and 60),
  updated_at    timestamptz not null default now()
);

alter table reading.settings enable row level security;

create policy settings_select on reading.settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy settings_insert on reading.settings for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy settings_update on reading.settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on reading.settings from public, anon;
grant select, insert, update on reading.settings to authenticated, service_role;
