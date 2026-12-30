# Good Pages

A personal reading tracker that replaces the "Book Progress" Google Sheet. Progress is logged as a percent, several books can be in progress at once, and each book can have a date or pace goal.

**Stack:** SvelteKit 3 (browser-only, static build) · [Cinder](https://cinder.website/) components · Supabase (`reading` schema) · installable PWA · Vercel.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in the publishable values:
   - `PUBLIC_SUPABASE_URL`
   - `PUBLIC_SUPABASE_ANON_KEY` (the publishable key, **never** the service-role key)
   - `PUBLIC_GOOGLE_BOOKS_KEY` (optional; see [Book search](#book-search))
   - `PUBLIC_AGENT_URL` (optional; see [Next-book picks](#next-book-picks-and-the-ai-switch))
3. `npm run dev`

## Database

The app shares the `family-journal` Supabase project, so everything lives in its own schema, `reading`. Nothing outside it is touched except references to `auth.users`.

1. Apply `supabase/migrations/*.sql` to the project.
2. **Manual step:** in the Supabase dashboard, open **Project Settings → Data API → Exposed schemas**, add `reading` next to the existing schemas, and save. This only adds to the list, so other apps are unaffected. Until this is done, the app gets "schema must be one of the following" errors.
3. Run the Supabase security and performance advisors.

What the migration creates:

| Object                       | Purpose                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `reading.books`              | One row per book, with an optional `date` or `pace` goal and a library due date                 |
| `reading.logs`               | Percent logged per book per day (several per day allowed)                                       |
| `reading.daily_progress`     | View: highest percent per book per day, the change from the previous logged day, and pages read |
| `reading.sync_book_status()` | Trigger: a log at 100% finishes the book; removing it reopens the book                          |

RLS restricts every row to its owner, and only `authenticated` has grants (nothing for `anon`).

### Moving to its own project later

```sh
pg_dump --schema=reading "$OLD_DB_URL" > reading.sql
psql "$NEW_DB_URL" < reading.sql
# then: update reading.books/logs set user_id = '<new auth user id>';
```

Swap the two env vars and redeploy.

## Importing the old sheet (one time, done)

`scripts/import-sheet.mjs` turns a CSV export of the sheet's **Daily Log** tab into SQL:

```sh
node scripts/import-sheet.mjs daily-log.csv <auth-user-id> > import.sql
```

Run `import.sql` in the Supabase SQL editor. It runs in one transaction, refuses to run if the user already has books, and needs no service-role key. The script prints per-book, monthly and yearly totals to compare with the sheet's Summary tab. Don't commit the CSV or the SQL; they contain personal reading data.

Stats sum the view's exact `pages` column and round once at the end. Summing the per-day rounded `pages_read` drifts by a few pages per book.

## Library

`/library` (Library in the home header, or All books → under Recently finished) lists every book with a status filter (All, Reading, Up next, Finished, Didn't finish, with counts) and forgiving search by title or author. All puts reading first, then Up next in priority order, then everything else by most recent activity. It shows 100 at a time. The filter is kept in the URL, so a book's Back link returns to the same list; Back on a book page goes wherever you came from. Logic and tests: `src/lib/library.ts`.

## Tags and recommended by

Books have `tags` (text array, stored lowercase and trimmed, at most 30) and `referred_by` (who recommended it, free text). Both are edited in the add, edit, Up next and start-reading forms (`src/lib/components/BookExtras.svelte`); tags you've used before are offered as one-tap suggestions. The book page shows them, and each tag opens the Library filtered to it. The Library has Tags and Recommended by filter rows that combine with the status filter (all kept in the URL as `status`, `tag`, `by`); recommenders match regardless of case or spacing ("Tyler" = " tyler "), and "Recommended by _name_" on a book page links to that filter. Search also matches tags and recommenders. The CSV export includes both (tags separated by `; `). **Suggested tags:** when you pick a search result (Add book) or a match in Find cover / Fill in details, up to 5 tags are suggested from Open Library's subjects and Google's categories (`src/lib/subjects.ts`): library labels and codes are dropped, Google categories count double, spellings of the same idea are merged ("science fiction" = "sci-fi"), and a tag you already use is suggested in your spelling. Nothing is added without a tap. Logic and tests: `src/lib/tags.ts`, `src/lib/library.ts`.

## Challenges and rereads

`/challenges` (linked from Stats, and from the home screen once you have an active challenge; nobody without one sees anything) holds reading challenges. Progress is never stored: `src/lib/challenges.ts` works it out from books and logs.

- **Books:** finished books in a period (year, month or custom), optionally only those with a tag and/or from a recommender.
- **Pages:** pages logged in the period, plus the whole page count of books finished in it without logs (same rule as Stats).
- **Prompts (checklist), paused:** hidden while the design is rethought (`PROMPTS_ENABLED = false` in `src/lib/challenges.ts`; tables and logic stay, so turning it back on needs no migration).
- **Pace:** ahead/behind an even pace through the period, a projection, and Done when reached.
- **Streaks:** current and longest run of days with a log (from the log dates; no table).

**Rereads** count each time. Read again on a finished or abandoned book creates a new book row with `reread_of` pointing at the first read, so each read has its own logs, start and finish, and counts in Stats and challenges. The book page lists every read ("Read 2 times"); the Library marks rereads.

Tables: `reading.challenges`, `reading.challenge_prompts` (owner-only RLS; prompts can only point at your own books), `books.reread_of`; View as reads them through `admin_view_challenges` / `admin_view_challenge_prompts`. Migration `20261207000000`.

## Your Year in Pages

`/year/<year>` shows a reading year as full-screen cards, one per screen: tap the right side or swipe left for the next, the left side for the previous (arrow keys and Escape on a keyboard), with progress segments across the top and Close. Linked from Stats ("Your 2026 in Pages", plus past years with a finished book); `YearReadyBanner.svelte` ("Your 2026 in Pages is ready") shows on Home. It's never called "Wrapped" and copies no brand's look.

- **Facts** (`buildYearFacts` in `src/lib/yearInPages.ts`, contract C1): books count by finish date (each reread copy counts), up to the cutoff, leaving out books whose finish date is an estimate (`finished_on_estimated`, counted as `estimatedLeftOut`). Logged pages are the exact daily progress pages in the year, rounded once. Busiest month: most books finished, ties to more logged pages. Streak: longest run of days with a log. Favorite: the 😀 book read fastest (only books with a real start; Goodreads imports have none), else the most recent 😀. Top author needs 2 or more books, else the most-used tag. "Didn't land": the most recent ☹️ book, said kindly.
- **Cutoff:** past years count the whole year. The current year counts up to the admin's recap cutoff (`app_settings`, Dec 22 by default), or today while that's ahead ("so far"). A year with a ready saved recap (`reading.year_recaps`) uses its frozen facts, so a recap built in December stays the same in January.
- **Since your recap:** for the current year after its cutoff, and for past years for good ("After your recap: …", Dec 30), the year page shows "Since your recap: 2 more books finished" under the cards with up to 3 titles ("and N more"), and the Home banner adds the same line: books finished after the cutoff through Dec 31, minus estimated dates (`finishedSinceRecap`). It's live, outside the frozen facts, AI copy and shared pictures, and follows View as.
- **Cards** (`src/lib/yearCards.ts`): template copy for each card; a card with nothing to say is skipped, never shown with zeros.
- **AI copy** (`src/lib/recap.ts`, `src/lib/recapFlow.svelte.ts`): the current year's recap is built once, in the background, on the first app open (Home or the year page) after the cutoff day has ended, with no waiting screen. The app saves a `building` row with the facts, asks the agent (`RecapRequest`, about 25 s; it reads the same facts with `get_year_facts`), then saves the reply in `copy` with status `ready`, which the database freezes. Only the current year, only with the AI switch on and an agent connected, never while viewing someone, and only when a book was finished. If the run fails, the recap is saved `ready` with no copy, so it freezes with template copy (no repeat paid runs); if the app closes or the switch goes off mid-run, the row stays `building` and a later open takes it over once it's 10 minutes old. Past years without a saved recap use template copy. Rendered as text, never HTML.
- **Which line shows:** per card, the AI's line when it passed the agent's fact check, else the template line (an AI line replaces the template's second sentence too, except the intro's). The reader type keeps its rules-based name; its line is the AI's (or the AI's description). The agent's suggested card order is used when it sends one. With the AI switch off, every card shows template copy.
- **Admin copy switch:** for admins, the year page has an **AI copy / Template copy** button next to Share (`?copy=template|ai`), and Admin → AI features links to both. Under View as it shows the viewed reader's saved recap (`admin_view_year_recap`, opted-in readers only).
- **Reactions and shares:** each card of your own saved recap has 😀 / ☹️ (tap again to clear), saved in `reading.recap_card_feedback` (`reaction` up/down), and a successful share or download adds one to that card's `shares` (closing the share sheet doesn't count). Reporting them to LangSmith is a separate step.
- **Reader type:** the first rule that matches, from a fixed list: The Devourer (50+ books), The Series Binger (3+ by one author, a third of the year), The Comfort Rereader (2+ rereads, a fifth of the year), The Marathoner (30-day streak), The Sprinter (median 7 days or fewer, 3+ timed books), The Tome Tamer (average 450+ pages), The Burst Reader (half the year in one month, 4+ books), The Explorer (6+ books, nearly all different authors), The Steady Reader (finishes in 8+ months), The Fresh Start (2 books or fewer), else The Page Turner.
- **Share:** each card saves as a PNG in the browser (`html-to-image`) and opens the share sheet where files can be shared, else downloads. Covers are fetched with CORS first; one whose site doesn't allow it shows its title in the picture instead (`src/lib/yearShare.ts`).
- **View as:** reads go through `readFrom` and `admin_view_year_recap`, so it works read-only while viewing.
- **Home banner:** "Your 2026 in Pages is ready" shows from the cutoff to Dec 31, and last year's through January (`bannerYear`). Hiding it is remembered per year on the device. With the AI switch off it shows at once (template copy); with it on, the current year's banner waits until the recap is ready (`recapBannerReady`).

## Recommendations

**Recommend** on any book page creates a link (`/r/<code>`, 128-bit random code) and opens the phone's share sheet (or copies the link). The first time, it asks for your name (`settings.display_name`, also in Settings → Your name), shown as "Recommended by".

- **Snapshot:** a recommendation stores the book's title, author, cover, pages, ISBN, tags, an optional note and your name. Editing your copy later doesn't change it.
- **Anyone signed in with the link** can open it (`reading.get_recommendation(code)`, security definer; it exposes no user id, and nobody can list recommendations). They see the book, your note and your tags as a starting point they can edit for their own copy, then **Add to Up next** (top/bottom) or **Start reading**. Their copy gets "Recommended by" your name.
- **Who added it:** `reading.add_recommendation(code, book)` records one add per person, with their display name (or email before the @). Your book page shows "Recommended · added by Tyler, …". Opening the link without adding leaves no trace.
- **No account yet:** sign-in is sign-up. A new email gets an account and a code, and the first load creates the person's `reading.settings` row. This needs "Allow new users to sign up" on in the Supabase project (Authentication → Sign In / Providers) and the 6-digit code (`{{ .Token }}`) in both the **Magic Link** and **Confirm signup** email templates. If sign-ups are switched off, the sign-in screen says they're paused and links to the owner's email (`src/lib/config.ts`).

Migration `20261209000000`. Tables: `recommendations` (owner-only RLS), `recommendation_adds` (visible to the adder and the sharer; written only by the function).

## Next-book picks and the AI switch

An agent suggests what to read next: sets of up to three picks, each with title, author, pages, a one-line reason from your own history and, when there's a pace to go on, a pace note ("About 2 weeks at your pace"). Pace is only shown, never used to choose. At most one pick comes from Up next, and it's last (the agent guarantees it; the app shows the order it gets). Contracts: `contracts/README.md`.

- **AI switch.** Admin → AI features (`reading.app_settings.ai_enabled`, one row; everyone reads it, only admins can update it). Off: no picks box, no Ask row, and no agent calls at all (`src/lib/agentClient.ts` refuses before anything is sent). If the row can't be read, AI stays off. The same page sets the swap and cool-down days and the Year in Pages cutoff. Loaded once per session (`src/lib/appSettings.svelte.ts`).
- **Where picks show** (`src/lib/components/PicksBox.svelte`): on the log screen right after a log reaches 100% and finishes the book; on Add book as suggestions; and on Home between Challenges and Up next, with an X that hides the box until the next set.
- **Buttons.** **Add to Up next** creates the book at the bottom of Up next and links it to the pick; **Skip** means never suggested again. An Up next pick offers **Start reading** instead. Answered picks leave an empty slot until the next set; with all three answered, the box hides.
- **Ask.** The Add book search field does both jobs: results end with an "Ask for picks: '…'" row, which moves to the top when the text starts with "something", "a book" or "what should", or nothing matches (`src/lib/ask.ts`). The agent runs only when Ask is tapped.
- **When a new set comes** (`src/lib/picks.ts`): `finished` when a book is finished; `weekly` on the first app open 7 or more days after the current set, only if something changed (a finish, a new log, or a reaction to picks); `swap` when nobody reacted to a set for the swap days (its unanswered picks become `swapped`). Otherwise the current set keeps showing. A new set retires the old set's unanswered picks as `swapped`.
- **Outcomes** (`added`, `started`, `skipped`, `dismissed`, `swapped`, plus `later_status` from a database trigger when a picked book is finished or abandoned) are saved on `reading.agent_picks` and sent with the next agent request; `feedback_sent_at` marks them sent once the request succeeds. Starting a picked book records `started`. Dismissed and swapped books can come back after the cool-down; the box also hides any repeat the agent sends early.
- **Agent.** The browser calls the agent directly (no proxy): an mda deployment on LangSmith, graph `goodpages-agent`, at `PUBLIC_AGENT_URL` (the deployment URL `mda deploy` prints, no trailing path). `src/lib/agentClient.ts` uses the LangGraph JS SDK (`@langchain/langgraph-sdk`, only its `RunsClient`, loaded on the first request): it creates a thread, then starts a run (streamed for picks, see Streamed steps below) with the request JSON as the user message, the reader's Supabase access token as `Authorization: Bearer` (mda's Supabase identity checks it) and the same token in the run context under `auth` (`{ "auth": { "supabase_token": … } }`; a top-level field would be copied into traces). The reply is the run's `structured_response` (a `PicksResponse`); a run without one shows "Couldn't get picks right now". Ask follow-ups on one visit to Add book share a thread, so "not that one" works; every other request gets a new thread. Failed runs aren't retried (a retry would start a second run). If a tool in the run reports the AI switch is off, nothing is shown, as with the switch.
- **Latency.** A run takes about 45 to 110 seconds. The box shows "Finding picks…" while the rest of the page works; you can leave the page (the request carries on and the set is saved), and requests queue one at a time.
- **Streamed steps** (`src/lib/picksProgress.ts`, `src/lib/components/PicksProgress.svelte`): picks runs are streamed (`runs.stream`, stream modes `custom` and `values`) instead of waited for. Each valid `PicksProgressEvent` (C4) on the `custom` mode adds a line under "Finding picks…" wherever the box shows it (Home, Add book, the log screen after a finish): ✓ for finished steps, a spinner on the newest, and on check steps the books turned down, in muted text ("Mistborn — Ask said not by Brandon Sanderson"). Plain text only, announced politely to screen readers; duplicates are dropped, steps sort by time and "done" is last. Once the set arrives the steps fold into "How these were picked" under it, for the rest of the session (never saved; leaving the page and coming back keeps them). The result is the run's last `values` chunk (its `structured_response`, as before). An agent that sends no steps shows the plain waiting screen. Recaps and Discuss still wait for their runs.
- **If the stream breaks:** after the run has started (its id comes with the first event), the app joins that run (`runs.join`) and still gets the set; it never starts a second run. If the server turns the stream request down (a 4xx other than sign-in or rate limits, e.g. an agent that can't stream), no run exists, so it waits for one (`runs.wait`). Sign-in, rate-limit, server and network errors before a run id show the usual error, as before.
- **Show reasoning (admins):** for admins the run also streams `messages-tuple`, and a **Show reasoning** button under the steps shows the model's own words (text and thinking from AI messages, one block per message; never tool calls or tool results) in a muted monospace box, live during the run and folded with the steps after. The choice is kept on the device (`localStorage`, `goodpages.showReasoning`). Readers never get the model's messages streamed.
- **CORS.** The deployment must allow the app's origins. mda reads `MDA_CORS_ORIGINS` (comma-separated) from the agent's `.env` or shell when deploying: `MDA_CORS_ORIGINS=https://goodpages.app,https://prettygoodreads.vercel.app`, then `mda deploy`.
- **Bundle.** The SDK's entry re-exports streaming code and `@langchain/core`; `vite.config.ts` marks `@langchain` modules side-effect free so the lazy agent chunk is about 34 KB (12 KB gzipped) instead of about 440 KB.
- **No agent.** With `PUBLIC_AGENT_URL` unset, `npm run dev` uses a stub that answers with the contract examples after a short delay; the live site shows no picks (below).
- **View as** shows no picks or Ask, and every picks write goes through `assertWritable()`.

Tables: `reading.app_settings`, `reading.agent_picks` (migrations `20261222*`).

- **Thumbs on the set:** "Good picks?" 👍 / 👎 under the picks rates the whole set (each pick already has Add or Skip). Tapping the same one again clears it. It's saved on every row of the set (`set_reaction`) and sent with the next agent request, like outcomes.

- **Marketing page:** the "New in Good Pages" section (picks and Your Year in Pages, with a link to What's new) shows only while the AI switch is on. Signed-out visitors can read that one value (`app_settings.ai_enabled`, migration `20261223000100`) and nothing else in `reading`.

- **Sample picks only in development:** the app's built-in stub agent answers only under `npm run dev`. On the live site, with no agent connected (`PUBLIC_AGENT_URL` unset), picks behave as if AI were off. The database also refuses any pick saved with `agent_version = 'stub'` (migration `20261223000200`).

- **Ask from Add book:** the "✦ Ask for picks" row sits right under the search box, above the results, whenever there's text. A clear request (starts like "something…", "recommend…" or "what should…", ends with "?", names a page limit like "under 300 pages", or asks for books like another) asks by itself after 1.5 s without typing (`isClearRequest` in `src/lib/ask.ts`); a plain title or author never does.

## Discuss

A book club conversation with the agent about any book in your library, spoiler-free up to where you are. Contracts: `DiscussRequest`/`DiscussResponse` (C4), MCP `get_library_book` and `get_discussions` (C2), table `reading.discussions` (migration `20261228000000`).

- **Where:** a **Discuss** button on every book page (Up next, reading, finished, abandoned) opens `/book/<id>/discuss`. No button when the AI switch is off, there's no agent (live site without `PUBLIC_AGENT_URL`), or during View as.
- **Opening:** with no saved messages, the app sends `{ kind: 'discuss', bookId, message: null }` and the agent opens with a short intro and 3 to 5 book club questions. The latest agent message's questions show as tappable suggestions until you answer; tapping one sends it ("let's talk about this one"). Earlier questions stay listed under their message.
- **Turns:** each message you send is a `DiscussRequest` with your text (Enter sends, Shift+Enter is a new line, at most 2,000 characters). Replies take 10 to 40 s: the screen shows "Thinking…", ignores a second send, and lets you leave; the request carries on in `src/lib/discussFlow.svelte.ts`, and the reply is saved and shown when you come back. A failed send puts your text back in the box.
- **Threads:** every turn is a run on a new LangGraph thread (`agentClient.discuss`). The conversation's memory is the saved discussion, which the agent reads with `get_discussions`, so the thread holds nothing it needs later and there is one source of truth across devices.
- **Saving:** after each successful reply the app saves the whole conversation (your message, then the reply with its `questions`, `traceId`, `spoilerLimitPercent`, `grounded` and, once you react, `reaction`) to `reading.discussions` with an upsert on `(user_id, book_id)`, under your own sign-in via `saveDiscussion` in `data.ts` (`assertWritable()` first). One discussion per book; opening the page again resumes it (re-read each visit). At most 1,000 messages are kept (oldest drop off). The agent never writes.
- **Check-in:** on opening a saved discussion, the app compares your progress (`discussPercent`, the same as `get_library_book`) with the latest agent message's saved `spoilerLimitPercent`. If you've read meaningfully further (a new stage: started or finished, or 10 points or more; `shouldCheckIn` in `src/lib/discuss.ts`), it sends `{ kind: 'discuss', bookId, message: null }` once on that visit. The screen shows "Catching up on where you are…", then the agent's reply with its new questions as suggestions, saved like any turn. No check-in for older saves without `spoilerLimitPercent`, during View as or with the AI switch off. A failed check-in shows the usual error and is tried again on the next visit.
- **Spoiler guard:** the agent stops at your current progress (it reads it with `get_library_book`). The page shows "No spoilers: you haven't started", "Spoiler-free up to 42%" or "Whole book" from the reply's `spoilerLimitPercent`; before the first reply of a visit, from your progress as the app computes it (`discussPercent` in `src/lib/discuss.ts`).
- **Grounded mode:** when the agent says it doesn't know the book well (`grounded`, or `knowledge` other than `well`), the page notes "I don't know this book in detail, so I'm going by its description and your thoughts." (when the agent's latest message, from this visit or saved, is grounded). `grounded` is saved on each agent message; older saves without it show no note.
- **Reactions:** under each agent reply, small 👍/👎 buttons ("Good reply" / "Not helpful", `aria-pressed` on the chosen one, which is highlighted). Tapping one sets the message's `reaction` (`'up'`/`'down'`, contract change 11); tapping the chosen one again clears it (`toggleReaction`, `setReaction` in `src/lib/discuss.ts`). The change shows at once and the whole conversation is saved through `saveDiscussion` (`reactToMessage` in `discussFlow.svelte.ts`); saves for a book run one after another, so a reaction and a reply saved close together can't overwrite each other. If saving fails, that message's reaction goes back and "Couldn't save your reaction: …" shows; the chat is never blocked, even while a reply is on its way. The agent reads reactions with the saved discussion and posts them to LangSmith as feedback (`reader_discuss_reaction`) on that reply's `traceId`. Not shown during View as or with the AI switch off, like the rest of Discuss.
- **Plain text:** agent and reader text render as text with line breaks kept, never as HTML.
- **Agent without Discuss:** a reply that isn't a valid `DiscussResponse` shows "Discuss isn't available yet. Try again later."; network and server errors show "Couldn't reach the book club right now." Nothing is saved for a failed turn.

## Up next and library holds

**Priority order.** Up-next books have `up_next_rank` 1..n per user, with no gaps. Every move goes through one database function, `reading.place_up_next(book, rank)` (null = bottom, out-of-range clamps), so the order can't end up half-moved. Triggers put new up-next books at the bottom and close the gap when a book is started or deleted. The Up next page (`/up-next`) has fuzzy find (`src/lib/fuzzy.ts`) → move to # / Top / Bottom, ↑/↓ in Reorder mode, and undo. Adding a book can choose Top, Bottom or a number. Ready holds are pinned above the numbered order; `rankForPosition` in `src/lib/holds.ts` maps "position k" to a rank around them.

**Feature flag.** Library-hold features are per user, behind `reading.settings.library_holds` (off by default; Settings → Track library holds). Off hides hold status, wait, place in line, the pinned Ready group and the start-reading due date. `loan_days` (default 21) sets that due date.

Books on the Up next shelf have `status = 'up_next'`. Library holds use five fields on `reading.books`: `hold_status` (`waiting`/`ready`), `hold_placed_on`, `hold_expected_on`, `hold_position`, `library_title_id`. **Start reading** (`/book/[id]/start`) sets the book to `reading` with a 20-day goal and, for holds, a due date 21 days out (`src/lib/holds.ts`).

**OverDrive/Libby integration (future):** Libby has no personal API; OverDrive's Circulation APIs require partner approval and the patron's library card and PIN. If access is granted, a sync would:

1. Fetch holds and loans for the patron.
2. Match each to a book by `library_title_id` (OverDrive's reserve ID), creating an `up_next` book when there's no match.
3. Write `hold_status`, `hold_position` and `hold_expected_on` (today + OverDrive's estimated wait days), and, for a new loan, run the same Start reading defaults with the loan's real due date.

Everything that reads holds goes through `src/lib/holds.ts`, so the screens wouldn't change.

## Goodreads import

Settings → **Import from Goodreads** (`/import`) reads Goodreads' "Export Library" CSV in the browser. Goodreads has had no public API since 2020. Shelves map as follows: read → finished (dated by Date Read), currently-reading → reading (started on Date Added), to-read → bottom of Up next (oldest added first), and a custom DNF/abandoned shelf → abandoned. Other shelves are skipped.

- **Duplicates:** books already in the app are skipped, matched by Goodreads ID or by title (series suffix ignored) plus author, where a missing author on either side still counts as a match.
- **Review list:** you can untick individual books before importing.
- **Undo:** the whole import can be undone.
- **No logs:** Goodreads has no daily progress, so imported books arrive without logs. They count toward books finished, not pages or days, and per-book duration and pace show "–".
- **Not imported:** ratings and reviews.

Logic and tests are in `src/lib/goodreads.ts`.

## Admin dashboard

`/admin` (linked from Settings for admins only) has the AI switch and pick timings (see [Next-book picks](#next-book-picks-and-the-ai-switch)) and shows per-user counts: books by status, logs, last log, days logged and pages in the last 30 days, and the library-holds setting. It never shows book titles or reading details.

- **Access** is enforced in the database. `reading.admin_stats()` is `security definer` (it has to count everyone's rows) and refuses anyone not in `reading.admins`, including direct API calls. Supabase's security advisor flags it as a callable definer function; that's expected.
- **Last seen:** the app records its last open in `settings.last_seen_at` (at most every 15 minutes, on open and when it comes back on screen, never during View as; `src/lib/lastSeen.ts`). Before someone opens a version that records it, the dashboard falls back to their last sign-in, which goes stale because sessions last for weeks.
- **Who's listed:** only people who use this app (they have a settings row, which is saved on first sign-in, or books), not every account in the shared project.
- **Adding an admin** is done by user id in the SQL editor, never in a migration:
  ```sql
  insert into reading.admins (user_id)
  select id from auth.users where email = '<their email>';
  ```

## Book search

Add book and Find cover search **Open Library** and, when `PUBLIC_GOOGLE_BOOKS_KEY` is set, **Google Books** at the same time (`src/lib/bookSearch.ts`). Open Library's search index can lag new releases by months; Google usually has them within days.

- **Merging:** Open Library results come first; a Google result is added only if it's a different book (same ISBN, or same title and author, counts as the same), otherwise it fills in a missing cover, page count or ISBN. Results are then ordered by how many typed words appear in the title and author (`src/lib/searchMerge.ts`).
- **ISBN search:** typing or pasting an ISBN-10 or ISBN-13 (dashes fine) looks up that edition instead (`src/lib/isbn.ts` converts ISBN-10 to ISBN-13). Open Library is tried in order: search index → catalog (Books API) → its `/isbn/` endpoint, which imports books it doesn't have yet from partner sources → catalog again. Google is asked in parallel.
- **Saved ISBN:** a book added or matched from a result with an ISBN keeps it, which helps later matching.
- **Google key:** create an API key in Google Cloud with the Books API enabled, restricted to the Books API and to the sites `goodpages.app/*` and `prettygoodreads.vercel.app/*` (it ships in the app, so the restriction is what protects it). Free quota is 1,000 requests a day. Set it in Vercel and redeploy. Without it, search uses Open Library only.

## View as (admin, read-only)

The admin can open a read-only view of someone's library to help test and fix things, and, since the admin is the sole owner of the app, the person no longer has to opt in: the Settings → Privacy toggle was removed (the admin dashboard's **Spoof** button is how it's used now). The `settings.allow_admin_view` column and the opt-in check in the `admin_view_*` functions still exist in the database; they're unused by the app and can be dropped in a later migration.

- **Database:** `reading.admin_view_books/logs/progress(p_user)` are `security definer` and refuse unless the caller is in `reading.admins` and the person has opted in. There are no write functions, and normal owner-only RLS is unchanged. `admin_view_start(p_user)` records `settings.admin_viewed_at`, which the person sees in their Settings.
- **App:** the admin dashboard shows **View as (read-only)** for opted-in people. While viewing, reads go through those functions (`src/lib/viewAs.svelte.ts`, `readFrom`), every write in `data.ts`, settings and matching throws `ReadOnlyError`, edit controls (`.write-only`) are hidden, screens that only make changes (Add, Import, Match, Settings, Log, Start) are blocked, and a banner shows who you're viewing with **Exit**. View mode lasts for the browser tab's session.

## Matching books to Open Library

Settings → **Match books** (`/match`) finds covers and page counts for books without a cover. The work runs **on the server** in the Supabase Edge Function `supabase/functions/reading-match-books`, so a locked phone or closed app doesn't stop it.

- **Starting:** the app sets `settings.match_requested_at` and calls the function with the person's sign-in. A Goodreads import starts it automatically.
- **Batches:** the function replies right away, then works through that person's books with no cover and `ol_checked_at` null, ~1 Open Library request a second, in ~100 s batches. It starts its own next batch until none remain, then clears `match_requested_at`. `match_lock_until` makes sure only one batch runs per person.
- **Self-healing:** if a chain breaks, the next app open sees unfinished work with nothing running and starts it again (`resumeMatchingIfStalled`).
- **Matching rules:** ISBN lookup first (search index, then the catalog, which has new releases the index lacks), then title + author. If Open Library has no confident match and the Edge Function secret `GOOGLE_BOOKS_KEY` is set, Google Books is tried the same way (ISBN, then quoted title + author) with the same strict checks. A match without a cover doesn't end the search: later sources are still tried for a cover, while the first match keeps its ID and page count.
- **Google key on the server:** it's the same website-restricted key as the app; the function sends `Referer: https://prettygoodreads.vercel.app/` (`APP_SITE` in the function) so Google accepts it; that address stays on the key's allowed list for this. Set it in Supabase → Edge Functions → Secrets. If Google errors (quota, bad key), the batch logs `backupError` and carries on with Open Library only. Only confident matches are saved (`src/lib/matching.ts`); fills only missing cover, `open_library_id` and page count.
- **Access:** the function uses Supabase's built-in service role, which never reaches the app, and only touches books belonging to the person whose token started it.
- **Shared code:** the function uses copies of `src/lib/matching.ts`, `openlibrary.ts` and `matchJob.ts` in `supabase/functions/_shared/`. Run `npm run sync:functions` after editing them (a test fails if they drift), then redeploy the function.

**Estimated finish dates.** When Goodreads has no Date Read, the import uses the date added and sets `books.finished_on_estimated`. Year in Pages, pace and the agent's backtest leave those books out. Books imported before the flag existed are flagged once with `supabase/scripts/backfill_finished_on_estimated.sql` (bulk dates with 3 or more imported finishes).

The Goodreads import saves ISBNs. Re-importing the same export offers to fill missing ISBNs on books imported earlier, matched by Goodreads ID, via `reading.set_isbns()`.

## MCP server

`api/mcp.ts` is a read-only [MCP](https://modelcontextprotocol.io) server for the reading agent, at `POST /api/mcp` (Streamable HTTP, Vercel Node runtime, via `mcp-handler`). Its ten tools are contract C2 (`src/lib/contracts/mcp.ts`): `get_reading_history`, `get_current_books`, `get_finish_timeline`, `get_up_next`, `search_candidates`, `get_book`, `get_year_facts`, `get_pick_history`, `get_library_book`, `get_discussions`. The logic lives in `src/lib/mcp/` and reuses `progress.ts`, `stats.ts`, `holds.ts` and `openlibrary.ts`, so numbers match the app.

- **Sign-in:** every call carries the reader's Supabase access token (`Authorization: Bearer …`). It's checked with Supabase Auth, then each tool reads through a client built from that token and the anon key, so the owner-only row rules decide what it sees. A missing or bad token gets `{ "error": "unauthorized" }`. No service-role key, anywhere (a test fails if one is mentioned in `api/` or `src/lib/mcp/`), and no tool writes.
- **AI switch:** every tool reads `reading.app_settings.ai_enabled` first and answers `{ "error": "ai_disabled" }` when it's off.
- **Pace** (`src/lib/mcp/pace.ts`), over the last 6 calendar months: if 3 or more books have logged progress with a page count, logged pages ÷ logged days (Stats' avg pages/day); else, with 5 or more real-dated finishes, their pages ÷ days in the window; else none. Shown on a pick, never used to choose one.
- **Page counts:** when Open Library's search has no page count for a work, `search_candidates` (for at most the first 5 such results) and `get_book` fill `pages` with the median page count of the work's editions that have one (`/works/<id>/editions.json`, within the same 10 s Open Library timeout). If that fails or no edition has one, `pages` stays null.
- **Descriptions** (`src/lib/mcp/googleDetails.ts`): `get_book` and `get_library_book` take the description from Open Library. When it has none (common for new releases), they ask Google Books with the app's public key `PUBLIC_GOOGLE_BOOKS_KEY` (the same key and matching as the public book page, shared in `src/lib/googleMatch.ts`): by ISBN first, then once by title and author, accepting only a volume that shares an ISBN or whose title and an author clearly agree (`pickGoogleMatch`). Google's HTML is cleaned to plain text (`cleanDescription`, at most 400 characters, as for Open Library), and its categories fill `subjects` when Open Library has none. `descriptionSource` says where the description came from (`openlibrary`, `googlebooks` or null). Google is not asked when Open Library has a description or there's no key; if it's down, slow (6 s) or out of quota, the tool answers with what Open Library had. Descriptions from either source are untrusted data.
- **Already have it:** `search_candidates` and `get_book` mark `inLibrary` by Open Library work, ISBN, or the ratings title-and-author key (`src/lib/mcp/bookKey.ts`, the same as `reading.book_key`).
- **Year facts:** returns a saved, ready recap from `reading.year_recaps` (`frozen: true`); otherwise computes the facts up to the admin's cutoff with `buildYearFacts`, the app's own code (`frozen: false`). A year that hasn't started is `not_found`.
- **Discuss tools** (`src/lib/mcp/discuss.ts`): `get_library_book` reads one of the reader's books by id with its status and `percent` (0 on Up next, 100 when finished, else the latest logged percent, as `progress.ts` `currentPercent`), plus `firstPublishYear`, `description` and `subjects` from Open Library by the matched work or ISBN, with the Google Books fallback for the description (see Descriptions above); if they fail those are null/empty and the tool still answers. Another reader's book id is `not_found`. `get_discussions` reads `reading.discussions` with each book's title and author: with `bookId`, that book's whole discussion (or none); without, the `limit` (default 5, at most 20) most recently updated, each trimmed to its last 6 messages. Malformed saved messages are dropped; agent messages keep `spoilerLimitPercent` (integer 0 to 100), `grounded` (boolean) and `reaction` (`'up'`/`'down'`) when valid, and an invalid value is dropped without dropping the message (`parseMessages` in `src/lib/discuss.ts`).
- **Dates:** "today" is the server's date (UTC on Vercel), since the request has no device time zone.
- **Imports:** the Node runtime compiles files one by one without bundling, so everything `api/mcp.ts` imports names its `.ts` file; `api/tsconfig.json` rewrites them to `.js`. `src/lib/mcp/imports.spec.ts` fails on an import that would break in production.
- **Deploy needs:** `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_ANON_KEY` in Vercel (already set for the app), and optionally `PUBLIC_GOOGLE_BOOKS_KEY` (already set for the app and the public book page) for the description fallback. Nothing else. Not deployed for the agent yet.
- **Isolation check:** the `mcp-isolation` CI job starts a throwaway local Supabase stack (`supabase/config.toml`, CLI 2.122.1; migrations apply on start), signs up two made-up readers and a local admin, and runs every tool as each reader, asserting neither sees the other's rows, plus `unauthorized` and `ai_disabled`. It's `src/lib/mcp/isolation.integration.spec.ts`, which `npm test` skips; `npm run test:mcp-integration` runs it against a local stack (needs `MCP_TEST_SUPABASE_URL`, `MCP_TEST_ANON_KEY`, `MCP_TEST_ADMIN_EMAIL`, `MCP_TEST_ADMIN_PASSWORD`).

## Sign-in

Sign-in uses a 6-digit email code (Supabase email OTP), the same as Family Journal. Magic links aren't used because on iPhone they open in Safari, which doesn't share a session with the home-screen app.

## What's new

`/whats-new` is the reader-facing changelog (linked from Settings, and public so the marketing page can link to it). Entries live in `src/lib/whatsNew.ts`, newest first: add one with every change readers will notice, in plain words, and leave out admin-only work. A test keeps it in date order.

## App updates

The service worker caches the app; a new deploy downloads in the background and takes over at once (`skipWaiting`). `src/lib/appUpdate.ts` then reloads the page into it, so nobody needs a double reload: it checks for updates when the app comes back on screen and hourly, and reloads when a new version has taken over, but only when it's safe (no text field focused, no form or dialog open), retrying every 2 s until then.

## Deploy

Hosted on Vercel at https://goodpages.app (the Vercel project is still named `prettygoodreads`, so https://prettygoodreads.vercel.app works too). Every push to the production branch deploys. `vercel.json` builds the static app into `build/` and rewrites every route to `index.html`. The project needs `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_ANON_KEY` set in Vercel; both are public values.

Share links (recommendations at `/r/…`, public book pages at `/b/…`) always use https://goodpages.app, whichever address the app is open on (`shareOrigin` in `src/lib/config.ts`; local dev keeps its own address).

## Scripts

| Command                    | What it does                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`              | Dev server                                                                                                         |
| `npm run build`            | Static build into `build/`                                                                                         |
| `npm test`                 | Unit tests (goal and status math in `src/lib/progress.ts`)                                                         |
| `npm run check`            | Type check                                                                                                         |
| `npm run contracts:export` | Regenerate `contracts/examples/*.json` from `src/lib/contracts/` (AI feature contracts; see `contracts/README.md`) |

## Dependencies

Versions are pinned exactly (`save-exact=true` in `.npmrc`). **Cinder** (`@lostgradient/cinder`) is pre-1.0 and its releases sometimes remove or rename imports, so upgrade it on its own, never in a bulk update:

1. Read its release notes for changes between the pinned version and the new one.
2. `npm install -E @lostgradient/cinder@<version>`
3. `npm test && npm run check && npm run build`, then check each screen on a phone-sized window.

**Known Cinder 0.30.0 gap:** ConfirmDialog renders Modal, Tooltip, Callout and Skeleton without loading their stylesheets, so `src/routes/+layout.svelte` imports those `…/styles` once. After upgrading Cinder, open a confirm dialog (Delete book) and check it's still a styled bottom sheet; drop the imports if Cinder has fixed it.

Cinder needs a recent Svelte 5 (see its `peerDependencies`), so a Cinder upgrade may need a Svelte upgrade too.

## Checks

GitHub Actions (`.github/workflows/check.yml`) runs the unit tests, type check, format check and a build on every push and pull request, plus the MCP isolation test against a local Supabase stack (see MCP server). Production deploys from `main`, so merge only when the check is green.

## Backup

Stats → **Export CSV** downloads every book and log as one CSV, one row per log. Supabase's free tier has no downloadable backups, so export now and then.

## Side safe areas

Some phones and foldables put the status bar and camera in a strip down one side, reported as a left/right safe-area inset. `--safe-left` / `--safe-right` in `src/app.css` (from `env(safe-area-inset-*)`, needing `viewport-fit=cover`) pad the page, and every `position: fixed` element (tab bar, undo message, Cinder's docked dialog sheet) is offset by them too. There's no device detection: upright phones report 0. To test, force `:root { --safe-right: 64px }` and check nothing sits in the strip or scrolls sideways.

## Dates

Logs and start dates are always sent as the **device's local date**. The database `current_date` default runs in UTC and is only a fallback.
