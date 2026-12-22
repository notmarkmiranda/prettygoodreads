/**
 * Reading the signed-in reader's rows. Every query runs on a client built from
 * the reader's own access token (see client.ts), so the owner-only row rules
 * decide what comes back; nothing here filters by user, and nothing writes.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LibraryBook } from '../contracts/mcp.ts';
import type { ISODate } from '../progress.ts';
import type { Rating } from '../ratings.ts';
import { fetchAll } from '../paging.ts';
import { LOAN_DAYS } from '../holds.ts';
import { check, McpFailure } from './errors.ts';

/** The `reading` schema on a reader's client. */
export type ReaderDb = ReturnType<SupabaseClient<any, any, any>['schema']>;

export type BookStatus = 'up_next' | 'reading' | 'finished' | 'abandoned';

/** The reading.books columns the tools use. */
export interface BookRow {
	id: string;
	title: string;
	author: string | null;
	cover_url: string | null;
	total_pages: number | null;
	external_id: string | null;
	status: BookStatus;
	start_percent: number;
	started_on: ISODate;
	finished_on: ISODate | null;
	finished_on_estimated: boolean;
	goal_type: 'date' | 'pace' | null;
	goal_date: ISODate | null;
	goal_pace: number | null;
	due_date: ISODate | null;
	up_next_rank: number | null;
	hold_status: 'waiting' | 'ready' | null;
	hold_placed_on: ISODate | null;
	hold_expected_on: ISODate | null;
	hold_position: number | null;
	library_title_id: string | null;
	isbn: string | null;
	open_library_id: string | null;
	tags: string[];
	referred_by: string | null;
	reread_of: string | null;
	rating: Rating | null;
	created_at: string;
}

export const BOOK_COLUMNS =
	'id,title,author,cover_url,total_pages,external_id,status,start_percent,started_on,finished_on,' +
	'finished_on_estimated,goal_type,goal_date,goal_pace,due_date,up_next_rank,hold_status,' +
	'hold_placed_on,hold_expected_on,hold_position,library_title_id,isbn,open_library_id,tags,' +
	'referred_by,reread_of,rating,created_at';

// numeric columns arrive as strings from PostgREST.
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function toBookRow(r: Record<string, unknown>): BookRow {
	return {
		...(r as unknown as BookRow),
		author: (r.author as string) ?? null,
		cover_url: (r.cover_url as string) ?? null,
		external_id: (r.external_id as string) ?? null,
		total_pages: num(r.total_pages),
		start_percent: Number(r.start_percent ?? 0),
		finished_on: (r.finished_on as string) ?? null,
		finished_on_estimated: r.finished_on_estimated === true,
		goal_type: r.goal_type === 'date' || r.goal_type === 'pace' ? r.goal_type : null,
		goal_date: (r.goal_date as string) ?? null,
		goal_pace: num(r.goal_pace),
		due_date: (r.due_date as string) ?? null,
		up_next_rank: num(r.up_next_rank),
		hold_status: r.hold_status === 'waiting' || r.hold_status === 'ready' ? r.hold_status : null,
		hold_placed_on: (r.hold_placed_on as string) ?? null,
		hold_expected_on: (r.hold_expected_on as string) ?? null,
		hold_position: num(r.hold_position),
		library_title_id: (r.library_title_id as string) ?? null,
		isbn: (r.isbn as string) ?? null,
		open_library_id: (r.open_library_id as string) ?? null,
		tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
		referred_by: (r.referred_by as string) ?? null,
		reread_of: (r.reread_of as string) ?? null,
		rating: r.rating === 'up' || r.rating === 'meh' || r.rating === 'down' ? r.rating : null
	};
}

/** The matched Open Library work: open_library_id, else an external_id that is a work. */
export const workOf = (b: Pick<BookRow, 'open_library_id' | 'external_id'>) =>
	b.open_library_id ?? (b.external_id?.startsWith('/works/') ? b.external_id : null);

export function toLibraryBook(b: BookRow): LibraryBook {
	return {
		id: b.id,
		title: b.title,
		author: b.author,
		pages: b.total_pages,
		tags: b.tags,
		rating: b.rating,
		isbn: b.isbn,
		openLibraryId: workOf(b),
		referredBy: b.referred_by,
		reread: b.reread_of !== null
	};
}

/** The reader's books, optionally only some statuses, every page. */
export async function loadBooks(db: ReaderDb, statuses?: BookStatus[]): Promise<BookRow[]> {
	try {
		const rows = await fetchAll<Record<string, unknown>>((from, to) => {
			let q = db.from('books').select(BOOK_COLUMNS);
			if (statuses) q = q.in('status', statuses);
			return q.order('id').range(from, to);
		});
		return rows.map(toBookRow);
	} catch (e) {
		console.error('mcp: books failed', String(e));
		throw new McpFailure('upstream', "Couldn't read books.");
	}
}

/** One row of reading.daily_progress; `pages` is exact (sum, then round). */
export interface ProgressDay {
	book_id: string;
	logged_on: ISODate;
	percent: number;
	delta: number;
	pages: number | null;
}

export async function loadProgress(
	db: ReaderDb,
	opts: { bookIds?: string[]; since?: ISODate } = {}
): Promise<ProgressDay[]> {
	if (opts.bookIds && opts.bookIds.length === 0) return [];
	try {
		const rows = await fetchAll<Record<string, unknown>>((from, to) => {
			let q = db.from('daily_progress').select('book_id,logged_on,percent,delta,pages');
			if (opts.bookIds) q = q.in('book_id', opts.bookIds);
			if (opts.since) q = q.gte('logged_on', opts.since);
			return q.order('logged_on').order('book_id').range(from, to);
		});
		return rows.map((r) => ({
			book_id: r.book_id as string,
			logged_on: r.logged_on as string,
			percent: Number(r.percent),
			delta: Number(r.delta),
			pages: num(r.pages)
		}));
	} catch (e) {
		console.error('mcp: progress failed', String(e));
		throw new McpFailure('upstream', "Couldn't read progress.");
	}
}

export interface ReaderSettings {
	libraryHolds: boolean;
	loanDays: number;
}

/** The reader's own settings; defaults when they have never saved any. */
export async function loadReaderSettings(db: ReaderDb): Promise<ReaderSettings> {
	const row = check(
		await db.from('settings').select('library_holds,loan_days').maybeSingle(),
		'settings'
	) as { library_holds?: boolean; loan_days?: number } | null;
	return {
		libraryHolds: row?.library_holds === true,
		loanDays: row?.loan_days ? Number(row.loan_days) : LOAN_DAYS
	};
}

export interface AppSettings {
	aiEnabled: boolean;
	swapDays: number;
	cooldownDays: number;
	/** Year in Pages counts reading up to this month and day (default Dec 22). */
	recapCutoffMonth: number;
	recapCutoffDay: number;
}

/** reading.app_settings (one row, readable by everyone signed in). */
export async function loadAppSettings(db: ReaderDb): Promise<AppSettings | null> {
	const row = check(
		await db
			.from('app_settings')
			.select('ai_enabled,pick_swap_days,pick_cooldown_days,recap_cutoff_month,recap_cutoff_day')
			.maybeSingle(),
		'app settings'
	) as {
		ai_enabled: boolean;
		pick_swap_days: number;
		pick_cooldown_days: number;
		recap_cutoff_month?: number;
		recap_cutoff_day?: number;
	} | null;
	if (!row) return null;
	return {
		aiEnabled: row.ai_enabled === true,
		swapDays: Number(row.pick_swap_days),
		cooldownDays: Number(row.pick_cooldown_days),
		recapCutoffMonth: Number(row.recap_cutoff_month ?? 12),
		recapCutoffDay: Number(row.recap_cutoff_day ?? 22)
	};
}

/** The reader's display name (reading.settings), for the recap's intro card. */
export async function loadDisplayName(db: ReaderDb): Promise<string | null> {
	const row = check(await db.from('settings').select('display_name').maybeSingle(), 'settings') as {
		display_name?: string | null;
	} | null;
	return row?.display_name ?? null;
}
