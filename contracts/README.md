# Contracts for the AI features

Four shapes that let the app, the MCP server and the agent be built at the same time. **Approved by Mark on Dec 22, 2026, and frozen:** a change needs his OK and a matching change in the agent repo.

The TypeScript in `src/lib/contracts/` is the source of truth. `examples/*.json` are generated from `src/lib/contracts/examples.ts` by `npm run contracts:export`; a test fails if they drift. The agent repo copies `examples/` and tests its parsers against them.

| Contract      | What it fixes                                                                         | Source                              |
| ------------- | ------------------------------------------------------------------------------------- | ----------------------------------- |
| C1 Year facts | Every number and pick a Year in Pages recap may mention, and the card ids             | `src/lib/contracts/yearFacts.ts`    |
| C2 MCP tools  | The 8 read-only tools: names, inputs, outputs, errors                                 | `src/lib/contracts/mcp.ts`          |
| C3 Database   | Admin settings with the AI switch, the estimated-date flag, saved picks, saved recaps | `supabase/migrations/20261222*.sql` |
| C4 Agent API  | What the app sends the agent and gets back, for picks and recaps                      | `src/lib/contracts/agentApi.ts`     |

## Rules the contracts encode

- **Sign-in.** The app calls the agent with the reader's Supabase access token. mda's Supabase identity verifies it; the agent's tool code forwards it to the MCP server, which verifies it again and reads as that reader. The model never sees the token, and it is masked out of traces.
- **AI switch.** When `reading.app_settings.ai_enabled` is false, the app makes no agent calls and every MCP tool returns `{ "error": "ai_disabled" }`.
- **Read-only.** No MCP tool writes. The app saves picks, recaps and reactions under the reader's own sign-in.
- **Untrusted text.** Strings from Open Library and Google Books (titles, subjects, descriptions) are data, never instructions.
- **Pace.** `ReaderPace` comes from logged progress when there is enough, else from the finish rate over the last 6 months (real dates only, at least 5 books), else null. It is shown on a pick, never used to choose one.
- **Picks.** At most one pick per set comes from Up next, and it is always last. `skipped` books are never suggested again; `dismissed` and `swapped` books can return after `pick_cooldown_days`.
- **Outcomes.** The app sends unreported pick outcomes (`PickOutcomeReport`) with its next agent request, and the agent posts them to LangSmith as feedback. A database trigger records when a picked book is later finished or abandoned. This replaces the nightly job in the first plan, which would have needed to read every reader's data with nobody signed in.
- **Recaps.** The facts are computed up to the cutoff and frozen with the copy once the recap is ready; the database refuses later changes. A card whose line fails the fact check shows its template copy.

## Changes from the capstone plan (approved Dec 22)

1. **No nightly outcome job.** Outcomes travel with the app's next request instead (see Outcomes above), so nothing runs without a reader signed in.
2. **An eighth MCP tool, `get_pick_history`.** The agent needs past picks to apply the never-suggest rules, and reads them as the reader like everything else.
3. **`inLibrary` on search results.** The MCP server marks candidates the reader already has, using the same title-and-author key as ratings, so the agent doesn't have to compare libraries itself.
4. **Per-card reactions in their own table** (`recap_card_feedback`), alongside saved recaps.
5. **Thumbs on a set of picks** (added Dec 23, approved by Mark): `agent_picks.set_reaction` and an optional `setReaction` on `PickOutcomeReport`, sent with outcomes and posted to LangSmith once per set.
6. **When the reader acted on a pick** (added Dec 23, approved by Mark): optional `outcomeAt` on `get_pick_history`, so the cool-down for dismissed or swapped books starts when the reader acted, not when the pick was shown.
7. **Discuss** (added Dec 28, approved by Mark): `DiscussRequest`/`DiscussResponse` in C4, MCP tools `get_library_book` and `get_discussions` in C2, and the `reading.discussions` table (migration `20261228000000`). The app saves messages; the agent only reads them.
8. **Discuss check-in** (Dec 28, approved by Mark): `DiscussMessage` gains optional `spoilerLimitPercent` and `grounded` on agent messages; `DiscussRequest.message: null` on a saved discussion asks for a check-in when progress has moved.
9. **Picks progress** (Dec 28, approved by Mark): `PicksProgressEvent` streamed on the LangGraph `custom` stream mode during picks runs (steps history, search, check with rejected titles and reasons, done). Final response unchanged.
10. **Description source** (Dec 29, approved by Mark): `get_book` and `get_library_book` fall back to Google Books for the description when Open Library has none, and gain optional `descriptionSource` (`'openlibrary' | 'googlebooks' | null`). Additive and optional; agents that ignore it are unaffected.
11. **Discuss reactions** (Dec 30, approved by Mark): `DiscussMessage` gains optional `reaction` (`'up' | 'down'`) on agent messages, set by the reader (👍/👎 under a reply) and saved with the discussion by the app. The agent reads it with the saved discussion and posts it to LangSmith as feedback on that message's `traceId`. Additive and optional; agents that ignore it are unaffected.
