/**
 * App side of background cover matching. The work runs in the Supabase Edge
 * Function `reading-match-books`, so a locked phone doesn't stop it.
 */
import { supabase, db } from './supabase';
import { assertWritable, viewing } from './viewAs.svelte.ts';

export interface MatchProgress {
	/** No cover and not yet checked: still to do. */
	pending: number;
	/** Checked, no confident match: left for Find cover. */
	noMatch: number;
	/** Have a cover. */
	covers: number;
	/** Matching has been asked for and isn't finished. */
	requested: boolean;
	/** A batch is running right now. */
	running: boolean;
}

/** Ask for covers to be found, then start the background job. */
export async function requestMatching(): Promise<void> {
	assertWritable();
	const { error } = await db()
		.from('settings')
		.upsert({ match_requested_at: new Date().toISOString() }, { onConflict: 'user_id' });
	if (error) throw new Error(error.message);
	await startJob();
}

/** Nudge the job (it does nothing if a batch is already running). */
export async function startJob(): Promise<void> {
	const { error } = await supabase.functions.invoke('reading-match-books', { body: {} });
	if (error) throw new Error(error.message);
}

const count = async (
	q: PromiseLike<{ count: number | null; error: { message: string } | null }>
) => {
	const { count, error } = await q;
	if (error) throw new Error(error.message);
	return count ?? 0;
};

export async function matchProgress(): Promise<MatchProgress> {
	const books = () => db().from('books').select('id', { count: 'exact', head: true });
	const [pending, noMatch, covers, settings] = await Promise.all([
		count(books().is('cover_url', null).is('ol_checked_at', null)),
		count(books().is('cover_url', null).not('ol_checked_at', 'is', null)),
		count(books().not('cover_url', 'is', null)),
		db().from('settings').select('match_requested_at, match_lock_until').maybeSingle()
	]);
	const s = settings.data;
	return {
		pending,
		noMatch,
		covers,
		requested: !!s?.match_requested_at && pending > 0,
		running: !!s?.match_lock_until && new Date(s.match_lock_until).getTime() > Date.now()
	};
}

/**
 * On app open: if matching was asked for, work remains and nothing is running,
 * restart it. This heals a chain that broke while the phone was away.
 */
export async function resumeMatchingIfStalled(): Promise<void> {
	if (viewing()) return;
	try {
		const p = await matchProgress();
		if (p.requested && !p.running) await startJob();
	} catch {
		/* best effort; the Match books page shows errors */
	}
}

/** Books checked before without a confident match: retry them in the background. */
export async function retryUnmatched(): Promise<void> {
	assertWritable();
	const { error } = await db()
		.from('books')
		.update({ ol_checked_at: null })
		.is('cover_url', null)
		.not('ol_checked_at', 'is', null);
	if (error) throw new Error(error.message);
	await requestMatching();
}
