/**
 * Builds the current year's Year in Pages recap in the background, once, on
 * the first app open after the cutoff day (Home and the year page call
 * `ensureRecap`). No waiting screen: the page shows template copy meanwhile,
 * and Home's "ready" banner waits for it while AI is on (recapBannerReady).
 *
 * 1. Save a 'building' row with the facts, which are final from here on.
 * 2. Ask the agent (about 25 s); it reads the same facts with get_year_facts.
 * 3. Save its copy and status 'ready'; the database then freezes the row.
 *
 * If the agent run fails, the recap is saved ready with no AI copy, so it
 * freezes with template copy (simple, and never re-runs a paid request on
 * every open). If the app closes mid-run, or the AI switch goes off mid-run,
 * the row stays 'building' and is taken over on a later open once it's
 * STALE_BUILD_MINUTES old.
 */
import { agentClient, AiDisabledError } from './agent.ts';
import { loadAppSettings } from './appSettings.svelte.ts';
import { finishRecap, getYearRecap, startRecapBuild } from './data.ts';
import { localToday } from './progress.ts';
import { shouldBuildRecap, toStoredCopy, type RecapStatus } from './recap.ts';
import { viewing } from './viewAs.svelte.ts';
import { loadYear, yearCutoff } from './yearData.ts';

/** The current year's saved recap status, as last read or written here. */
export const recapState = $state<{ year: number | null; status: RecapStatus | null }>({
	year: null,
	status: null
});

let running: Promise<void> | null = null;

/** Read the status and, when it's time, build. Safe to call on every open. */
export function ensureRecap(): Promise<void> {
	running ??= build().finally(() => (running = null));
	return running;
}

async function build(): Promise<void> {
	const today = localToday();
	const year = Number(today.slice(0, 4));
	const row = await getYearRecap(year);
	recapState.year = year;
	recapState.status = row?.status ?? null;

	const settings = await loadAppSettings();
	const cutoff = await yearCutoff(year);
	if (!cutoff) return;
	const action = shouldBuildRecap({
		year,
		today,
		cutoff,
		aiOn: settings.ai_enabled && agentClient.available,
		viewing: !!viewing(),
		row
	});
	if (!action) return;

	const loaded = await loadYear(year, today);
	// Nothing finished: no recap to write (and no banner to show).
	if (!loaded || loaded.source === 'saved' || loaded.soFar || loaded.facts.booksFinished === 0)
		return;
	if (!(await startRecapBuild(loaded.facts, action, row))) return;
	recapState.status = 'building';

	let copy = null;
	try {
		copy = toStoredCopy(await agentClient.recap({ kind: 'recap', year }), year);
	} catch (e) {
		// Switched off mid-run: leave it building, to be retried with AI back on.
		if (e instanceof AiDisabledError) return;
		console.warn('Year in Pages: the agent failed; keeping template copy.', e);
	}
	await finishRecap(year, copy);
	recapState.status = 'ready';
}
