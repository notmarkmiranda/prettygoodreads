// Background cover matching for Pretty Good Reads.
//
// Called by the app with the person's sign-in token. Replies right away, then
// matches that person's books (no cover, not yet checked) against Open Library,
// with Google Books as a backup when GOOGLE_BOOKS_KEY is set, in ~100-second
// batches, starting its own next batch until none remain. The phone can lock;
// if a chain ever breaks, the app calls this again on next open.
//
// Uses the project's built-in service role (Supabase provides it to functions;
// it never reaches the app), but only ever reads or writes books belonging to
// the person whose token started the job.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { runMatchBatch, type PendingBook } from '../_shared/matchJob.ts';
import { configureOpenLibrary, lookupIsbn, searchByTitleAuthor } from '../_shared/openlibrary.ts';
import { googleQuery, searchGoogle } from '../_shared/googlebooks.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SELF_URL = `${SUPABASE_URL}/functions/v1/reading-match-books`;
// Optional Google Books backup (Edge Function secret). It's the app's
// website-restricted key, so requests carry the app's site as the Referer.
const GOOGLE_KEY = Deno.env.get('GOOGLE_BOOKS_KEY') ?? '';
const APP_SITE = 'https://prettygoodreads.vercel.app/';

const BUDGET_MS = 100_000; // stay well inside the free plan's 150 s limit
const PACE_MS = 1_100; // ~1 Open Library request per second
const LOCK_MS = 180_000; // one batch per person at a time
const MAX_CHAIN = 200; // safety stop (~20,000 books)

const REQUEST_TIMEOUT_MS = 15_000; // a stalled request fails rather than hanging the batch

configureOpenLibrary({
	userAgent: 'PrettyGoodReads/1.0 (personal reading tracker)',
	timeoutMs: REQUEST_TIMEOUT_MS
});

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const reading = () => admin.schema('reading');

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
	});

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
	'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

/** Take the per-person lease; false if another batch holds it. */
async function takeLock(userId: string): Promise<boolean> {
	const now = new Date();
	await reading()
		.from('settings')
		.upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
	const { data } = await reading()
		.from('settings')
		.update({ match_lock_until: new Date(now.getTime() + LOCK_MS).toISOString() })
		.eq('user_id', userId)
		.or(`match_lock_until.is.null,match_lock_until.lt.${now.toISOString()}`)
		.select('user_id');
	return (data?.length ?? 0) > 0;
}

async function releaseLock(userId: string, done: boolean) {
	const patch: Record<string, unknown> = { match_lock_until: null };
	if (done) patch.match_requested_at = null;
	await reading().from('settings').update(patch).eq('user_id', userId);
}

async function runBatch(userId: string, chain: number) {
	if (!(await takeLock(userId))) return;
	let remaining = 0;
	let failed = false;
	try {
		const pendingQuery = () =>
			reading()
				.from('books')
				.select('id,title,author,isbn,cover_url,total_pages,open_library_id', { count: 'exact' })
				.eq('user_id', userId)
				.is('cover_url', null)
				.is('ol_checked_at', null);

		const result = await runMatchBatch(
			{
				getPending: async (limit) => {
					const { data, error } = await pendingQuery().order('created_at').limit(limit);
					if (error) throw new Error(error.message);
					return (data ?? []) as PendingBook[];
				},
				save: async (id, patch) => {
					const { error } = await reading()
						.from('books')
						.update(patch)
						.eq('id', id)
						.eq('user_id', userId);
					if (error) throw new Error(error.message);
				},
				countPending: async () => {
					const { count } = await pendingQuery().limit(0);
					return count ?? 0;
				},
				// Index first, then the catalog (new releases are often missing from the index).
				searchByIsbn: (isbn) => lookupIsbn(isbn),
				searchByTitleAuthor: (t, a) => searchByTitleAuthor(t, a),
				searchBackup: GOOGLE_KEY
					? (q) =>
							searchGoogle(googleQuery(q), GOOGLE_KEY, {
								limit: 'isbn' in q ? 3 : 5,
								referer: APP_SITE,
								signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
							})
					: undefined,
				sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
				now: () => Date.now()
			},
			{ budgetMs: BUDGET_MS, paceMs: PACE_MS }
		);
		remaining = result.remaining;
		failed = !!result.error;
		console.log(JSON.stringify({ chain, google: !!GOOGLE_KEY, ...result }));
	} finally {
		await releaseLock(userId, remaining === 0);
	}
	// Keep going in a fresh invocation. On repeated Open Library failure, stop and
	// let the app resume later rather than looping.
	if (remaining > 0 && !failed && chain < MAX_CHAIN) {
		await fetch(SELF_URL, {
			method: 'POST',
			headers: { Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ user_id: userId, chain: chain + 1 })
		}).catch((e) => console.error('chain failed', e));
	}
}

Deno.serve(async (req) => {
	if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
	if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

	const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
	const body = await req.json().catch(() => ({}));

	let userId: string;
	let chain = 0;
	if (token === SERVICE_KEY && typeof body.user_id === 'string') {
		// A batch starting the next one.
		userId = body.user_id;
		chain = Number(body.chain) || 0;
	} else {
		// The app, on behalf of whoever is signed in.
		const { data, error } = await admin.auth.getUser(token);
		if (error || !data.user) return json({ error: 'Not signed in' }, 401);
		userId = data.user.id;
	}

	EdgeRuntime.waitUntil(runBatch(userId, chain));
	return json({ started: true }, 202);
});
