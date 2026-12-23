-- Thumbs up or down on a whole set of next-book picks ("Good picks?").
--
-- Each pick already has its own answer (Add to Up next or Skip), so the thumbs
-- rate the set. It's stored on every row of the set; like outcomes, it's sent
-- to the agent with the next request (feedback_sent_at cleared) and posted to
-- LangSmith as feedback on the run that made the set.

alter table reading.agent_picks
  add column set_reaction text check (set_reaction in ('up', 'down')),
  add column set_reaction_at timestamptz;
