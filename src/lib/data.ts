import { db } from './supabase';
import { assertWritable, readFrom, viewing } from './viewAs.svelte.ts';
import type { Rating, RatingCounts, RatingKey } from './ratings.ts';
import { fetchAll } from './paging.ts';
import { localToday, type BookGoal, type DayProgress, type ISODate } from './progress';
import type { HoldFields } from './holds';
import type { Challenge, Prompt } from './challenges.ts';
import { rowsFromResponse, visiblePicks, type ChangeSignals, type SavedPick } from './picks.ts';
import type { PickOutcome, PickTrigger, PicksResponse } from './contracts/agentApi.ts';
import { appSettingsProblem, toAppSettings, type AppSettings } from './appSettings.ts';
import type { DiscussMessage, RecapResponse } from './contracts/agentApi.ts';
import { parseMessages } from './discuss.ts';
import type { CardId, YearFacts } from './contracts/yearFacts.ts';
import { mergeFeedback, type Reaction, type RecapFeedback, type RecapRow } from './recap.ts';

export type BookStatus = 'up_next' | 'reading' | 'finished' | 'abandoned';

export interface Book extends BookGoal, HoldFields {
	id: string;
	title: string;
	author: string | null;
	cover_url: string | null;
	total_pages: number | null;
	external_id: string | null;
	status: BookStatus;
	/** How progress is entered; logs are always stored as a percent. */
	track_by: 'percent' | 'pages';
	finished_on: ISODate | null;
	/** 1..n priority among up-next books; null otherwise. */
	up_next_rank: number | null;
	isbn: string | null;
	/** Matched Open Library work (external_id may hold a Goodreads ID). */
	open_library_id: string | null;
	ol_checked_at: string | null;
	/** Free-form labels, lowercase (see src/lib/tags.ts). */
	tags: string[];
	/** Who recommended the book. */
	referred_by: string | null;
	/** For a reread: the first read of the same book (each read is its own row). */
	reread_of: string | null;
	/** Your rating of this read (see src/lib/ratings.ts). */
	rating: Rating | null;
	created_at: string;
}

export interface Log {
	id: string;
	book_id: string;
	logged_on: ISODate;
	percent: number;
	created_at: string;
}

/** A row of reading.daily_progress. `pages` is exact; sum it, then round. */
export interface ProgressRow extends DayProgress {
	book_id: string;
	pages_read: number | null;
	pages: number | null;
}

export type BookInput = Omit<
	Book,
	| 'id'
	| 'created_at'
	| 'status'
	| 'finished_on'
	| 'track_by'
	| 'up_next_rank'
	| 'isbn'
	| 'open_library_id'
	| 'ol_checked_at'
	| 'tags'
	| 'referred_by'
	| 'reread_of'
	| 'rating'
	| keyof HoldFields
> &
	Partial<HoldFields> &
	Partial<
		Pick<
			Book,
			'isbn' | 'open_library_id' | 'ol_checked_at' | 'tags' | 'referred_by' | 'reread_of' | 'rating'
		>
	> & {
		track_by?: Book['track_by'];
		status?: BookStatus;
	};

// numeric columns arrive as strings from PostgREST; normalise them.
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function toBook(r: Record<string, unknown>): Book {
	return {
		...(r as unknown as Book),
		start_percent: Number(r.start_percent),
		goal_pace: n(r.goal_pace),
		total_pages: n(r.total_pages),
		track_by: r.track_by === 'pages' ? 'pages' : 'percent',
		hold_status: (r.hold_status as Book['hold_status']) ?? null,
		hold_placed_on: (r.hold_placed_on as string) ?? null,
		hold_expected_on: (r.hold_expected_on as string) ?? null,
		hold_position: n(r.hold_position),
		up_next_rank: n(r.up_next_rank),
		isbn: (r.isbn as string) ?? null,
		open_library_id: (r.open_library_id as string) ?? null,
		ol_checked_at: (r.ol_checked_at as string) ?? null,
		library_title_id: (r.library_title_id as string) ?? null,
		tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
		referred_by: (r.referred_by as string) ?? null,
		reread_of: (r.reread_of as string) ?? null,
		rating: r.rating === 'up' || r.rating === 'meh' || r.rating === 'down' ? r.rating : null
	};
}

function toProgress(r: Record<string, unknown>): ProgressRow {
	return {
		book_id: r.book_id as string,
		logged_on: r.logged_on as string,
		percent: Number(r.percent),
		delta: Number(r.delta),
		pages_read: n(r.pages_read),
		pages: n(r.pages)
	};
}

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
	if (res.error) throw new Error(res.error.message);
	return res.data as T;
}

/** Every tag you've used, for suggestions in the book forms. */
export async function listTags(): Promise<string[]> {
	const rows = await fetchAll<{ tags: string[] }>((from, to) =>
		readFrom('books').not('tags', 'eq', '{}').order('id').range(from, to)
	);
	return [...new Set(rows.flatMap((r) => r.tags ?? []))].sort();
}

/** Every book, paged past PostgREST's 1,000-row cap (Goodreads imports get big). */
export async function listBooks(): Promise<Book[]> {
	const rows = await fetchAll<Record<string, unknown>>((from, to) =>
		readFrom('books').order('started_on', { ascending: false }).order('id').range(from, to)
	);
	return rows.map(toBook);
}

/** Thrown when a book or challenge isn't in the library being shown. */
export class NotFoundError extends Error {
	constructor(what: 'book' | 'challenge') {
		const whose = viewing() ? `${viewing()!.email}'s` : 'your';
		super(
			`This ${what} isn't in ${whose} library. It may have been deleted, or it belongs to someone else.`
		);
		this.name = 'NotFoundError';
	}
}

export async function getBook(id: string): Promise<Book> {
	const row = check(await readFrom('books').eq('id', id).maybeSingle());
	if (!row) throw new NotFoundError('book');
	return toBook(row);
}

/**
 * Daily progress rows (one per book per logged day), every page of them:
 * Stats, streaks and challenges read the whole history, which outgrows one
 * 1,000-row response in time.
 */
export async function listProgress(bookIds?: string[]): Promise<ProgressRow[]> {
	const rows = await fetchAll<Record<string, unknown>>((from, to) => {
		let q = readFrom('daily_progress').order('logged_on').order('book_id');
		if (bookIds) q = q.in('book_id', bookIds);
		return q.range(from, to);
	});
	return rows.map(toProgress);
}

export async function listLogs(bookId: string): Promise<Log[]> {
	const rows = check(
		await readFrom('logs')
			.eq('book_id', bookId)
			.order('logged_on', { ascending: false })
			.order('created_at', { ascending: false })
	);
	return rows.map((r: Record<string, unknown>) => ({
		...(r as unknown as Log),
		percent: Number(r.percent)
	}));
}

/** Every log for the signed-in user (for the CSV export), every page. */
export async function listAllLogs(): Promise<Log[]> {
	const rows = await fetchAll<Record<string, unknown>>((from, to) =>
		readFrom('logs').order('logged_on').order('id').range(from, to)
	);
	return rows.map((r) => ({ ...(r as unknown as Log), percent: Number(r.percent) }));
}

/** Insert a log and return its id (so it can be undone). */
export async function addLog(bookId: string, loggedOn: ISODate, percent: number): Promise<string> {
	assertWritable();
	const row = check(
		await db()
			.from('logs')
			.insert({ book_id: bookId, logged_on: loggedOn, percent })
			.select('id')
			.single()
	) as { id: string };
	return row.id;
}

export async function updateLog(id: string, loggedOn: ISODate, percent: number): Promise<void> {
	assertWritable();
	check(await db().from('logs').update({ logged_on: loggedOn, percent }).eq('id', id));
}

export async function deleteLog(id: string): Promise<void> {
	assertWritable();
	check(await db().from('logs').delete().eq('id', id));
}

export async function createBook(input: BookInput): Promise<Book> {
	assertWritable();
	return toBook(check(await db().from('books').insert(input).select('*').single()));
}

/**
 * Insert many books (an import) in chunks; returns the new ids in order.
 * Up-next rows get consecutive ranks at the bottom from the database trigger.
 */
export async function createBooks(rows: Partial<BookInput>[]): Promise<string[]> {
	assertWritable();
	const ids: string[] = [];
	for (let i = 0; i < rows.length; i += 200) {
		const data = check(
			await db()
				.from('books')
				.insert(rows.slice(i, i + 200))
				.select('id')
		) as { id: string }[];
		ids.push(...data.map((r) => r.id));
	}
	return ids;
}

/**
 * Move a reading or abandoned book back to the top of Up next. Its logs are
 * removed (an unstarted book shouldn't count toward stats); the returned undo
 * puts the status and logs back exactly.
 */
export async function unstartBook(book: Book, logs: Log[]): Promise<() => Promise<void>> {
	assertWritable();
	if (logs.length) check(await db().from('logs').delete().eq('book_id', book.id));
	check(await db().from('books').update({ status: 'up_next' }).eq('id', book.id));
	await placeUpNext(book.id, 1);
	const previous = book.status;
	return async () => {
		check(await db().from('books').update({ status: previous }).eq('id', book.id));
		if (logs.length) {
			check(
				await db()
					.from('logs')
					.insert(
						logs.map((l) => ({
							book_id: book.id,
							logged_on: l.logged_on,
							percent: l.percent,
							created_at: l.created_at
						}))
					)
			);
		}
	};
}

/** Fill missing ISBNs on many books in one call (Goodreads re-import). Returns how many changed. */
export async function setIsbns(rows: { id: string; isbn: string }[]): Promise<number> {
	assertWritable();
	let total = 0;
	for (let i = 0; i < rows.length; i += 500) {
		const { data, error } = await db().rpc('set_isbns', { p_rows: rows.slice(i, i + 500) });
		if (error) throw new Error(error.message);
		total += Number(data) || 0;
	}
	return total;
}

/**
 * Fill in ratings on many of your books at once (a Goodreads re-import), only
 * where you haven't rated them yet. Returns how many were set.
 */
export async function setRatings(rows: { id: string; rating: Rating }[]): Promise<number> {
	assertWritable();
	let total = 0;
	for (const r of ['up', 'meh', 'down'] as Rating[]) {
		const ids = rows.filter((x) => x.rating === r).map((x) => x.id);
		for (let i = 0; i < ids.length; i += 150) {
			const { data, error } = await db()
				.from('books')
				.update({ rating: r })
				.in('id', ids.slice(i, i + 150))
				.is('rating', null)
				.select('id');
			if (error) throw new Error(error.message);
			total += data?.length ?? 0;
		}
	}
	return total;
}

/** Clear ratings on these books (undoing a ratings re-import). */
export async function clearRatings(ids: string[]): Promise<void> {
	assertWritable();
	for (let i = 0; i < ids.length; i += 150) {
		check(
			await db()
				.from('books')
				.update({ rating: null })
				.in('id', ids.slice(i, i + 150))
		);
	}
}

/**
 * Add tags and fill an empty "Recommended by" on books already in the app (a
 * Goodreads re-import). The rows already hold the merged tags; a recommender is
 * only written where the field is still empty. Returns how many books changed.
 */
export async function updateBooksMeta(
	rows: { id: string; tags?: string[]; referred_by?: string }[]
): Promise<number> {
	assertWritable();
	let changed = 0;
	for (let i = 0; i < rows.length; i += 8) {
		const results = await Promise.all(
			rows.slice(i, i + 8).map(async (r) => {
				const patch: { tags?: string[]; referred_by?: string } = {};
				if (r.tags) patch.tags = r.tags;
				if (r.referred_by) patch.referred_by = r.referred_by;
				let q = db().from('books').update(patch).eq('id', r.id);
				if (!r.tags && r.referred_by) q = q.is('referred_by', null);
				const { data, error } = await q.select('id');
				if (error) throw new Error(error.message);
				return data?.length ?? 0;
			})
		);
		changed += results.reduce((a, b) => a + b, 0);
	}
	return changed;
}

/** Delete many books by id (undoing an import). */
export async function deleteBooks(ids: string[]): Promise<void> {
	assertWritable();
	for (let i = 0; i < ids.length; i += 200) {
		check(
			await db()
				.from('books')
				.delete()
				.in('id', ids.slice(i, i + 200))
		);
	}
}

export async function updateBook(id: string, patch: Partial<BookInput>): Promise<void> {
	assertWritable();
	check(await db().from('books').update(patch).eq('id', id));
	if (patch.status === 'reading') await markPickStarted(id);
}

/**
 * Move an up-next book to a rank (null = bottom); others shift. Out-of-range
 * ranks clamp. Returns the rank it landed on. One database call, so the order
 * can't end up half-moved.
 */
export async function placeUpNext(bookId: string, rank: number | null): Promise<number> {
	assertWritable();
	const { data, error } = await db().rpc('place_up_next', { p_book: bookId, p_rank: rank });
	if (error) throw new Error(error.message);
	return Number(data);
}

export async function deleteBook(id: string): Promise<void> {
	assertWritable();
	check(await db().from('books').delete().eq('id', id));
}

/** Group progress rows by book id. */
export function byBook(rows: ProgressRow[]): Map<string, ProgressRow[]> {
	const m = new Map<string, ProgressRow[]>();
	for (const r of rows) {
		const list = m.get(r.book_id) ?? [];
		list.push(r);
		m.set(r.book_id, list);
	}
	return m;
}

// ---------------------------------------------------------------------------
// Rereads: each read is its own book row, linked to the first read.

/** Every read of a book (the first read and its rereads), oldest first. */
export async function listReads(book: Pick<Book, 'id' | 'reread_of'>): Promise<Book[]> {
	const root = book.reread_of ?? book.id;
	const rows = check(await readFrom('books').or(`id.eq.${root},reread_of.eq.${root}`));
	return rows.map(toBook).sort((a: Book, b: Book) => a.created_at.localeCompare(b.created_at));
}

/**
 * Start another read of a finished or abandoned book: a new up-next book with
 * the same details, linked to the first read. Returns it; the caller sends the
 * person to Start reading or leaves it on Up next.
 */
export async function createReread(book: Book): Promise<Book> {
	assertWritable();
	return createBook({
		title: book.title,
		author: book.author,
		cover_url: book.cover_url,
		external_id: book.external_id,
		total_pages: book.total_pages,
		isbn: book.isbn,
		open_library_id: book.open_library_id,
		track_by: book.track_by,
		tags: book.tags,
		referred_by: book.referred_by,
		reread_of: book.reread_of ?? book.id,
		status: 'up_next',
		start_percent: 0,
		started_on: localToday(),
		goal_type: null,
		goal_date: null,
		goal_pace: null,
		due_date: null
	} as BookInput);
}

// ---------------------------------------------------------------------------
// Challenges (progress is worked out in challenges.ts, never stored).

const toChallenge = (r: Record<string, unknown>): Challenge => ({
	...(r as unknown as Challenge),
	target: n(r.target)
});

const toPrompt = (r: Record<string, unknown>): Prompt => ({
	...(r as unknown as Prompt),
	position: Number(r.position) || 0,
	rule_min_pages: n(r.rule_min_pages)
});

export async function listChallenges(): Promise<Challenge[]> {
	const rows = check(await readFrom('challenges').order('ends_on').order('created_at'));
	return rows.map(toChallenge);
}

export async function getChallenge(id: string): Promise<Challenge> {
	const row = check(await readFrom('challenges').eq('id', id).maybeSingle());
	if (!row) throw new NotFoundError('challenge');
	return toChallenge(row);
}

export async function listPrompts(challengeId?: string): Promise<Prompt[]> {
	let q = readFrom('challenge_prompts').order('position').order('created_at');
	if (challengeId) q = q.eq('challenge_id', challengeId);
	return check(await q).map(toPrompt);
}

export type ChallengeInput = Omit<Challenge, 'id'>;
export type PromptInput = Pick<
	Prompt,
	'text' | 'rule_min_pages' | 'rule_tag' | 'rule_referred_by' | 'book_id'
>;

export async function createChallenge(
	c: ChallengeInput,
	prompts: PromptInput[] = []
): Promise<string> {
	assertWritable();
	const row = check(await db().from('challenges').insert(c).select('id').single()) as {
		id: string;
	};
	if (prompts.length)
		check(
			await db()
				.from('challenge_prompts')
				.insert(prompts.map((p, i) => ({ ...p, challenge_id: row.id, position: i })))
		);
	return row.id;
}

export async function updateChallenge(id: string, patch: Partial<ChallengeInput>): Promise<void> {
	assertWritable();
	check(await db().from('challenges').update(patch).eq('id', id));
}

export async function deleteChallenge(id: string): Promise<void> {
	assertWritable();
	check(await db().from('challenges').delete().eq('id', id));
}

export async function addPrompt(
	challengeId: string,
	p: PromptInput,
	position: number
): Promise<void> {
	assertWritable();
	check(
		await db()
			.from('challenge_prompts')
			.insert({ ...p, challenge_id: challengeId, position })
	);
}

export async function updatePrompt(id: string, patch: Partial<PromptInput>): Promise<void> {
	assertWritable();
	check(await db().from('challenge_prompts').update(patch).eq('id', id));
}

export async function deletePrompt(id: string): Promise<void> {
	assertWritable();
	check(await db().from('challenge_prompts').delete().eq('id', id));
}

// ---------------------------------------------------------------------------
// Recommendations: a snapshot of a book behind a random code (see migration
// 20261209000000). Others read it only through get_recommendation(code).

export interface Recommendation {
	code: string;
	from_name: string;
	note: string | null;
	title: string;
	author: string | null;
	cover_url: string | null;
	total_pages: number | null;
	isbn: string | null;
	open_library_id: string | null;
	tags: string[];
	/** You sent it. */
	is_mine: boolean;
	/** Your copy, if you already added it from this link. */
	added_book_id: string | null;
}

/** 22 random URL-safe characters (128 bits). */
export function newRecommendationCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}

export async function createRecommendation(
	book: Book,
	fromName: string,
	note: string | null
): Promise<string> {
	assertWritable();
	const code = newRecommendationCode();
	check(
		await db()
			.from('recommendations')
			.insert({
				code,
				from_name: fromName,
				note: note?.trim() || null,
				title: book.title,
				author: book.author,
				cover_url: book.cover_url,
				total_pages: book.total_pages,
				isbn: book.isbn,
				open_library_id: book.open_library_id,
				tags: book.tags,
				source_book_id: book.id
			})
	);
	return code;
}

/**
 * For someone else's book link: a recommendation code for that book (made in
 * its owner's name if needed), so the link opens the "add to your library"
 * page. Null for a missing book or your own.
 */
export async function shareCodeForBook(bookId: string): Promise<string | null> {
	const { data, error } = await db().rpc('share_code_for_book', { p_book: bookId });
	if (error) throw new Error(error.message);
	return (data as string | null) ?? null;
}

/** Your newest recommendation of this book, so sharing it again reuses the link. */
export async function latestRecommendation(
	bookId: string
): Promise<{ code: string; note: string | null } | null> {
	const rows = check(
		await db()
			.from('recommendations')
			.select('code, note')
			.eq('source_book_id', bookId)
			.order('created_at', { ascending: false })
			.limit(1)
	) as { code: string; note: string | null }[];
	return rows[0] ?? null;
}

export async function getRecommendation(code: string): Promise<Recommendation | null> {
	const rows = check(await db().rpc('get_recommendation', { p_code: code })) as Record<
		string,
		unknown
	>[];
	const r = rows[0];
	if (!r) return null;
	return {
		...(r as unknown as Recommendation),
		total_pages: n(r.total_pages),
		tags: Array.isArray(r.tags) ? (r.tags as string[]) : []
	};
}

/** After adding the book to your library: record it so the sender sees it. */
export async function recordRecommendationAdd(code: string, bookId: string): Promise<void> {
	assertWritable();
	const { error } = await db().rpc('add_recommendation', { p_code: code, p_book: bookId });
	if (error) throw new Error(error.message);
}

/** Who added your recommendations of this book, oldest first (names only). */
export async function listRecommendationAdds(bookId: string): Promise<string[]> {
	const { data, error } = await db()
		.from('recommendations')
		.select('recommendation_adds(adder_name, created_at)')
		.eq('source_book_id', bookId);
	if (error) return [];
	const adds = (data as { recommendation_adds: { adder_name: string; created_at: string }[] }[])
		.flatMap((r) => r.recommendation_adds ?? [])
		.sort((a, b) => a.created_at.localeCompare(b.created_at));
	return [...new Set(adds.map((a) => a.adder_name))];
}

/** Rate (or clear the rating of) one of your books. */
export async function setRating(bookId: string, rating: Rating | null): Promise<void> {
	assertWritable();
	check(await db().from('books').update({ rating }).eq('id', bookId));
}

/**
 * Everyone's rating totals for these books, in order (matched across
 * libraries by ISBN, Open Library work, Google ID, or title + author).
 */
export async function ratingCounts(keys: RatingKey[]): Promise<RatingCounts[]> {
	const out: RatingCounts[] = [];
	for (let i = 0; i < keys.length; i += 50) {
		const chunk = keys.slice(i, i + 50);
		const { data, error } = await db().rpc('rating_counts', { p_books: chunk });
		if (error) throw new Error(error.message);
		const rows = (data as { idx: number; up: number; meh: number; down: number }[]) ?? [];
		const byIdx = new Map(rows.map((r) => [r.idx, r]));
		for (let j = 0; j < chunk.length; j++) {
			const r = byIdx.get(j);
			out.push({ up: r?.up ?? 0, meh: r?.meh ?? 0, down: r?.down ?? 0 });
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// Next-book picks from the agent (reading.agent_picks; rules in picks.ts).
// The app saves every set and what the reader did with it, under their own
// sign-in. Not available in View as: reads return nothing, writes refuse.

const toPick = (r: Record<string, unknown>): SavedPick => ({
	...(r as unknown as SavedPick),
	set_reaction: r.set_reaction === 'up' || r.set_reaction === 'down' ? r.set_reaction : null,
	set_reaction_at: (r.set_reaction_at as string) ?? null,
	position: Number(r.position),
	total_pages: n(r.total_pages),
	from_up_next: r.from_up_next === true
});

/** Your recent picks, newest first (enough history for the cool-down rules). */
export async function listPicks(limit = 200): Promise<SavedPick[]> {
	if (viewing()) return [];
	const rows = check(
		await db()
			.from('agent_picks')
			.select('*')
			.order('shown_at', { ascending: false })
			.order('position')
			.limit(limit)
	) as Record<string, unknown>[];
	return rows.map(toPick);
}

/** The current set's picks still waiting for an answer (what the picks box shows). */
export async function listOpenPicks(cooldownDays: number, now = new Date()): Promise<SavedPick[]> {
	return visiblePicks(await listPicks(), now, cooldownDays);
}

/** Picks whose outcome the agent hasn't been sent yet. */
export async function listUnreportedOutcomes(): Promise<SavedPick[]> {
	if (viewing()) return [];
	const rows = check(
		await db()
			.from('agent_picks')
			.select('*')
			.is('feedback_sent_at', null)
			.or('outcome.not.is.null,later_status.not.is.null,set_reaction.not.is.null')
			.order('shown_at')
	) as Record<string, unknown>[];
	return rows.map(toPick);
}

/** Save a set from the agent. An Up next book id is kept only if it's one of yours. */
export async function savePickSet(res: PicksResponse, trigger: PickTrigger): Promise<SavedPick[]> {
	assertWritable();
	if (!res.picks.length) return [];
	const named = res.picks.map((p) => p.bookId).filter((id): id is string => !!id);
	const own = named.length
		? (check(await db().from('books').select('id').in('id', named)) as { id: string }[])
		: [];
	const rows = rowsFromResponse(res, trigger, new Set(own.map((b) => b.id)));
	const saved = check(await db().from('agent_picks').insert(rows).select('*')) as Record<
		string,
		unknown
	>[];
	return saved.map(toPick).sort((a, b) => a.position - b.position);
}

/**
 * Record what you did with picks. A new outcome is unreported until the next
 * agent request; pass `reported` when it was just sent (a swap's own request).
 */
export async function setPickOutcome(
	ids: string[],
	outcome: PickOutcome,
	opts: { bookId?: string; reported?: boolean } = {}
): Promise<void> {
	assertWritable();
	if (!ids.length) return;
	const now = new Date().toISOString();
	check(
		await db()
			.from('agent_picks')
			.update({
				outcome,
				outcome_at: now,
				feedback_sent_at: opts.reported ? now : null,
				...(opts.bookId ? { book_id: opts.bookId } : {})
			})
			.in('id', ids)
	);
}

/** Thumbs on a whole set (null clears it); sent with the next agent request. */
export async function setPickSetReaction(
	setId: string,
	reaction: 'up' | 'down' | null
): Promise<void> {
	assertWritable();
	check(
		await db()
			.from('agent_picks')
			.update({
				set_reaction: reaction,
				set_reaction_at: reaction ? new Date().toISOString() : null,
				feedback_sent_at: null
			})
			.eq('set_id', setId)
	);
}

/** After a successful agent request: these outcomes have been sent. */
export async function markFeedbackSent(ids: string[]): Promise<void> {
	assertWritable();
	if (!ids.length) return;
	check(
		await db()
			.from('agent_picks')
			.update({ feedback_sent_at: new Date().toISOString() })
			.in('id', ids)
	);
}

/** Add to Up next: a new book at the bottom of Up next, linked to the pick. */
export async function addPickToUpNext(pick: SavedPick): Promise<Book> {
	assertWritable();
	const book = await createBook({
		title: pick.title,
		author: pick.author,
		cover_url: pick.cover_url,
		external_id: pick.open_library_id,
		open_library_id: pick.open_library_id,
		isbn: pick.isbn,
		total_pages: pick.total_pages,
		status: 'up_next',
		// started_on is a placeholder until Start reading sets it.
		start_percent: 0,
		started_on: localToday(),
		goal_type: null,
		goal_date: null,
		goal_pace: null,
		due_date: null
	} as BookInput);
	await setPickOutcome([pick.id], 'added', { bookId: book.id });
	return book;
}

/**
 * Starting a book that came from a pick (added, or an Up next pick) records
 * outcome `started`. Best effort: never blocks starting the book.
 */
async function markPickStarted(bookId: string): Promise<void> {
	try {
		await db()
			.from('agent_picks')
			.update({ outcome: 'started', outcome_at: new Date().toISOString(), feedback_sent_at: null })
			.eq('book_id', bookId)
			.or('outcome.is.null,outcome.eq.added');
	} catch {
		/* the picks table may not exist yet; starting the book is what matters */
	}
}

/** Your newest log and finish, for "something changed since the last set". */
export async function pickChangeSignals(): Promise<ChangeSignals> {
	const [log, fin] = await Promise.all([
		db().from('logs').select('created_at').order('created_at', { ascending: false }).limit(1),
		db()
			.from('books')
			.select('finished_on')
			.eq('status', 'finished')
			.not('finished_on', 'is', null)
			.order('finished_on', { ascending: false })
			.limit(1)
	]);
	return {
		lastLogAt: (check(log) as { created_at: string }[])[0]?.created_at ?? null,
		lastFinishedOn: (check(fin) as { finished_on: ISODate }[])[0]?.finished_on ?? null
	};
}

// ---------------------------------------------------------------------------
// App-wide settings (admins only; the row rules refuse anyone else).

export async function saveAppSettings(s: AppSettings, userId: string | null): Promise<AppSettings> {
	assertWritable();
	const problem = appSettingsProblem(s);
	if (problem) throw new Error(problem);
	const rows = check(
		await db()
			.from('app_settings')
			.update({ ...s, updated_at: new Date().toISOString(), updated_by: userId })
			.eq('id', true)
			.select('*')
	) as Record<string, unknown>[];
	if (!rows.length) throw new Error('Only admins can change app settings.');
	return toAppSettings(rows[0]);
}

// ---------------------------------------------------------------------------
// Saved Year in Pages recaps (reading.year_recaps) and per-card reactions and
// shares (reading.recap_card_feedback). See recap.ts for the rules.

/** A saved recap row: status, frozen facts and the AI's copy. */
export interface SavedRecap extends RecapRow {
	facts: unknown;
	copy: unknown;
}

/**
 * A year's saved recap, yours or (View as) the viewed reader's through
 * admin_view_year_recap. Null when there's none or it can't be read.
 */
export async function getYearRecap(year: number): Promise<SavedRecap | null> {
	try {
		const t = viewing();
		const cols = 'status, created_at, facts, copy';
		const res = t
			? await db()
					.rpc('admin_view_year_recap', { p_user: t.userId, p_year: year })
					.select(cols)
					.maybeSingle()
			: await db().from('year_recaps').select(cols).eq('year', year).maybeSingle();
		if (res.error) return null;
		return (res.data as SavedRecap | null) ?? null;
	} catch {
		return null;
	}
}

/**
 * Claim this year's recap build with its facts, frozen from here on. 'insert'
 * makes the row; 'retry' takes over a stale one (only if it's still the row
 * that was read). False when another tab or device got there first.
 */
export async function startRecapBuild(
	facts: YearFacts,
	action: 'insert' | 'retry',
	stale?: RecapRow | null
): Promise<boolean> {
	assertWritable();
	const row = {
		year: facts.year,
		cutoff: facts.cutoff,
		facts,
		copy: null,
		status: 'building',
		trace_id: null,
		agent_version: null,
		built_at: null,
		created_at: new Date().toISOString()
	};
	if (action === 'insert') {
		const { error } = await db().from('year_recaps').insert(row);
		if (error?.code === '23505') return false;
		if (error) throw new Error(error.message);
		return true;
	}
	if (!stale) return false;
	const rows = check(
		await db()
			.from('year_recaps')
			.update(row)
			.eq('year', facts.year)
			.eq('status', stale.status)
			.eq('created_at', stale.created_at)
			.select('year')
	) as unknown[];
	return rows.length > 0;
}

/**
 * Save the AI's copy and mark the recap ready, which freezes it. Null copy
 * (the agent failed or had nothing usable) freezes it with template copy.
 */
export async function finishRecap(year: number, copy: RecapResponse | null): Promise<void> {
	assertWritable();
	check(
		await db()
			.from('year_recaps')
			.update({
				copy,
				status: 'ready',
				trace_id: copy?.traceId || null,
				agent_version: copy?.agentVersion || null,
				built_at: new Date().toISOString()
			})
			.eq('year', year)
			.eq('status', 'building')
	);
}

/** Your reactions and share counts on a year's cards (none while viewing). */
export async function listRecapFeedback(year: number): Promise<RecapFeedback> {
	if (viewing()) return {};
	const rows = check(
		await db().from('recap_card_feedback').select('card, reaction, shares').eq('year', year)
	) as { card: unknown; reaction: unknown; shares: unknown }[];
	return mergeFeedback(rows);
}

/**
 * Save a card's reaction (null clears it) or share count. Needs this year's
 * saved recap row (the table's foreign key).
 */
export async function saveRecapFeedback(
	year: number,
	card: CardId,
	change: { reaction: Reaction | null } | { shares: number }
): Promise<void> {
	assertWritable();
	check(
		await db()
			.from('recap_card_feedback')
			.upsert(
				{ year, card, ...change, updated_at: new Date().toISOString() },
				{ onConflict: 'user_id,year,card' }
			)
	);
}

// ---------------------------------------------------------------------------
// Book club discussions (reading.discussions; rules in discuss.ts). One per
// book, saved by the app under your own sign-in after each agent reply; the
// agent only reads them. Not available in View as.

/** Your saved discussion of a book, oldest message first (empty when there's none). */
export async function getDiscussion(bookId: string): Promise<DiscussMessage[]> {
	if (viewing()) return [];
	const row = check(
		await db().from('discussions').select('messages').eq('book_id', bookId).maybeSingle()
	) as { messages: unknown } | null;
	return parseMessages(row?.messages);
}

/** Save the whole discussion of a book (one row per book, made on first save). */
export async function saveDiscussion(bookId: string, messages: DiscussMessage[]): Promise<void> {
	assertWritable();
	check(
		await db()
			.from('discussions')
			.upsert(
				{ book_id: bookId, messages, updated_at: new Date().toISOString() },
				{ onConflict: 'user_id,book_id' }
			)
	);
}
