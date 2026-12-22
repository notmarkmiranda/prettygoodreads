-- Saved "Your Year in Pages" recaps.
--
-- One row per reader per year, for the current year's recap only (past years
-- use template copy and aren't saved). The facts are computed up to the
-- cutoff and frozen with the AI's copy once the recap is ready: the trigger
-- below refuses any change to them after that. Per-card reactions and shares
-- live in recap_card_feedback. Owner-only, like every reading table.

create table reading.year_recaps (
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  year           int not null check (year between 2000 and 2100),
  cutoff         date not null,
  facts          jsonb not null,
  -- The AI's copy (contract C4's RecapResponse). Null: template copy only.
  copy           jsonb,
  status         text not null default 'building' check (status in ('building', 'ready', 'failed')),
  trace_id       text,
  agent_version  text,
  built_at       timestamptz,
  created_at     timestamptz not null default now(),
  primary key (user_id, year)
);

alter table reading.year_recaps enable row level security;

create policy year_recaps_select on reading.year_recaps for select to authenticated
  using (user_id = (select auth.uid()));
create policy year_recaps_insert on reading.year_recaps for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy year_recaps_update on reading.year_recaps for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on reading.year_recaps from public, anon, authenticated;
grant select, insert, update on reading.year_recaps to authenticated;

-- A ready recap is frozen: its facts, copy and cutoff never change.
create function reading.freeze_year_recap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'ready' and (
       new.facts is distinct from old.facts
    or new.copy is distinct from old.copy
    or new.cutoff is distinct from old.cutoff
    or new.status is distinct from old.status) then
    raise exception 'This recap is final and can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger year_recaps_freeze
  before update on reading.year_recaps
  for each row execute function reading.freeze_year_recap();

revoke all on function reading.freeze_year_recap() from public, anon;

create table reading.recap_card_feedback (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  year        int not null,
  card        text not null check (card in (
                'intro', 'bigNumber', 'busiestMonth', 'streak', 'favorite',
                'topAuthorOrTag', 'didNotLand', 'readerType', 'coverWall')),
  reaction    text check (reaction in ('up', 'down')),
  shares      int not null default 0 check (shares >= 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, year, card),
  foreign key (user_id, year) references reading.year_recaps (user_id, year) on delete cascade
);

alter table reading.recap_card_feedback enable row level security;

create policy recap_card_feedback_all on reading.recap_card_feedback for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on reading.recap_card_feedback from public, anon, authenticated;
grant select, insert, update on reading.recap_card_feedback to authenticated;

-- View as (admin, read-only, opted-in readers only): read someone's saved
-- recap, for the admin template-vs-AI switch.
create function reading.admin_view_year_recap(p_user uuid, p_year int)
returns setof reading.year_recaps
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform reading.admin_view_check(p_user);
  return query select * from reading.year_recaps r where r.user_id = p_user and r.year = p_year;
end;
$$;

revoke all on function reading.admin_view_year_recap(uuid, int) from public, anon;
grant execute on function reading.admin_view_year_recap(uuid, int) to authenticated;
