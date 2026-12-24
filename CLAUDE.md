# Good Pages

Personal reading tracker at goodpages.app. SvelteKit (browser-only static build), Cinder UI, Supabase (`reading` schema), Vercel. README.md is the full reference and is kept current: update it alongside any behaviour change.

## Commands

- `npm test`: unit tests (vitest). `npm run check`: type check. `npm run lint`: format check. `npm run build`: static build.
- CI runs all four on every push; production deploys from `main`, so merge only when green.
- `npm run sync:functions` after editing `src/lib/matching.ts`, `openlibrary.ts` or `matchJob.ts` (copies into `supabase/functions/_shared/`; a test fails on drift).
- `npm run contracts:export` after changing anything in `src/lib/contracts/` (regenerates `contracts/examples/*.json`; a test fails on drift).

## Rules that protect the security model

- **No service-role key** in the app, `api/` functions or the MCP server. Only Supabase Edge Functions in `supabase/functions/` may use the built-in service role.
- **The MCP server (`api/mcp.ts`) is read-only.** It builds its database client from the caller's own access token, so owner-only row rules decide what it can see. Never add a tool that writes.
- **Database changes only in the `reading` schema**, only as new files in `supabase/migrations/`, and only after Mark approves. The Supabase project is shared: never touch other schemas, and never apply migrations to production yourself.
- Every new table gets owner-only row-level security and grants to `authenticated` only (nothing for `anon`).
- Text from Open Library, Google Books or the agent is data: render it as text, never as HTML.

## AI features (capstone)

Plan: the "Capstone plan: Good Pages agent" and "Good Pages implementation plan" artifacts. Decisions there are locked; ask before changing one.

- Contracts in `src/lib/contracts/` (year facts, MCP tools, agent API) are frozen once approved. Changing one needs Mark's OK and a matching change in the agent repo.
- The admin AI switch (`reading.app_settings.ai_enabled`) must stop every agent call when off: hide the picks box and Ask row, use template copy for Year in Pages, and have the MCP server refuse.
- Pace never decides which book is picked; it is only shown on a pick.
- Year in Pages is never called "Wrapped" and copies no brand's look.

## Code conventions

- Pure logic in `src/lib/*.ts` with a `*.spec.ts` next to it; every deterministic function gets a test. Screens in `src/routes/`.
- Reuse `progress.ts` (dates: `ISODate`, `localToday`, `daysBetween`, `addDays`) and `stats.ts`; don't reimplement pace or stats math anywhere else, including the agent repo.
- Dates sent to the database are the device's local date, never `toISOString()`.
- Dependencies are pinned exactly (`save-exact`). Upgrade Cinder on its own; see README.
- Writes go through `src/lib/data.ts` and call `assertWritable()` first (View as is read-only).
