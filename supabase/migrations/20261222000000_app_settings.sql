-- App-wide settings that only admins can change, including the AI switch.
--
-- One row for the whole app (id is always true). Everyone signed in can read
-- it, because the app and the MCP server need ai_enabled and the pick timings;
-- only admins (reading.admins) can update it. Nobody can insert or delete.

create table reading.app_settings (
  id                  boolean primary key default true check (id),
  -- Off: no picks box or Ask row, template copy for Year in Pages, and the MCP
  -- server refuses every tool, so nothing reaches the agent.
  ai_enabled          boolean not null default true,
  -- An unanswered set of picks is swapped after this many days.
  pick_swap_days      int not null default 14 check (pick_swap_days between 1 and 90),
  -- A swapped-out or dismissed book can be suggested again after this many days.
  pick_cooldown_days  int not null default 56 check (pick_cooldown_days between 0 and 365),
  -- Year in Pages counts reading up to this month and day of the year.
  recap_cutoff_month  smallint not null default 12 check (recap_cutoff_month between 1 and 12),
  recap_cutoff_day    smallint not null default 22 check (recap_cutoff_day between 1 and 31),
  updated_at          timestamptz not null default now(),
  updated_by          uuid references auth.users on delete set null
);

insert into reading.app_settings (id) values (true);

alter table reading.app_settings enable row level security;

create policy app_settings_select on reading.app_settings for select to authenticated
  using (true);

create policy app_settings_update on reading.app_settings for update to authenticated
  using (exists (select 1 from reading.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from reading.admins a where a.user_id = (select auth.uid())));

revoke all on reading.app_settings from public, anon, authenticated;
grant select, update on reading.app_settings to authenticated;
