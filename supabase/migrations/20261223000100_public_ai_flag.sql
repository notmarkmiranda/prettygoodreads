-- Let signed-out visitors read one value: whether AI features are on.
--
-- The marketing page shows its "New: picks and Your Year in Pages" section
-- only while the admin AI switch is on, including for visitors who aren't
-- signed in. This grants anon the schema and that single column, nothing
-- else: no other table, view or function in `reading` is granted to anon
-- (checked Dec 23: none executable or selectable by anon).

grant usage on schema reading to anon;
grant select (ai_enabled) on reading.app_settings to anon;

create policy app_settings_select_anon on reading.app_settings for select to anon
  using (true);
