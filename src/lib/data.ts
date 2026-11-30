import { db } from './supabase';
import { assertWritable, readFrom } from './viewAs.svelte.ts';
import type { BookGoal, DayProgress, ISODate } from './progress';
import type { HoldFields } from './holds';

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
	| keyof HoldFields
> &
	Partial<HoldFields> &
	Partial<Pick<Book, 'isbn' | 'open_library_id' | 'ol_checked_at' | 'tags' | 'referred_by'>> & {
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
		referred_by: (r.referred_by as string) ?? null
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
	const rows = check(await readFrom('books').not('tags', 'eq', '{}'));
	return [...new Set((rows as { tags: string[] }[]).flatMap((r) => r.tags ?? []))].sort();
}

/** Every book, paged past PostgREST's 1,000-row cap (Goodreads imports get big). */
export async function listBooks(): Promise<Book[]> {
	const PAGE = 1000;
	const out: Book[] = [];
	for (let from = 0; ; from += PAGE) {
		const rows = check(
			await readFrom('books')
				.order('started_on', { ascending: false })
				.order('id')
				.range(from, from + PAGE - 1)
		);
		out.push(...rows.map(toBook));
		if (rows.length < PAGE) return out;
	}
}

export async function getBook(id: string): Promise<Book> {
	return toBook(check(await readFrom('books').eq('id', id).single()));
}

export async function listProgress(bookIds?: string[]): Promise<ProgressRow[]> {
	let q = readFrom('daily_progress').order('logged_on');
	if (bookIds) q = q.in('book_id', bookIds);
	return check(await q).map(toProgress);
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

/** Every log for the signed-in user (for the CSV export). Paged past PostgREST's 1,000-row cap. */
export async function listAllLogs(): Promise<Log[]> {
	const PAGE = 1000;
	const out: Log[] = [];
	for (let from = 0; ; from += PAGE) {
		const rows = check(
			await readFrom('logs')
				.order('logged_on')
				.order('id')
				.range(from, from + PAGE - 1)
		);
		out.push(
			...rows.map((r: Record<string, unknown>) => ({
				...(r as unknown as Log),
				percent: Number(r.percent)
			}))
		);
		if (rows.length < PAGE) return out;
	}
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
