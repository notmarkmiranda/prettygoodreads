-- Never save sample picks from the app's built-in stub agent.
--
-- The stub exists only for local development. If a build ever falls back to
-- it on the live site, the database refuses its picks instead of filling
-- readers' pick history with sample books.

delete from reading.agent_picks where agent_version = 'stub';

alter table reading.agent_picks
  add constraint agent_picks_not_stub check (agent_version <> 'stub');
