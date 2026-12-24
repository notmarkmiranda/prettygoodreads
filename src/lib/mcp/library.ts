/** get_reading_history, get_current_books and get_up_next. */
import type {
	GetCurrentBooksOutput,
	GetReadingHistoryOutput,
	GetUpNextOutput
} from '../contracts/mcp.ts';
import { summarize, type ISODate } from '../progress.ts';
import { perBook } from '../stats.ts';
import { arrangeUpNext } from '../holds.ts';
import {
	loadBooks,
	loadProgress,
	loadReaderSettings,
	toLibraryBook,
	type BookRow,
	type ProgressDay,
	type ReaderSettings
} from './db.ts';
import { optDate, optInt, type Input } from './input.ts';
import type { ToolContext } from './context.ts';

// --- get_reading_history -----------------------------------------------------

export function buildReadingHistory(
	books: BookRow[],
	days: ProgressDay[],
	opts: { since: ISODate | null; limit: number },
	today: ISODate
): GetReadingHistoryOutput {
	const matching = books
		.filter((b) => b.status === 'finished' || b.status === 'abandoned')
		.filter((b) => !opts.since || (b.finished_on !== null && b.finished_on >= opts.since))
		.sort(
			(a, b) =>
				(b.finished_on ?? '').localeCompare(a.finished_on ?? '') ||
				b.created_at.localeCompare(a.created_at) ||
				a.id.localeCompare(b.id)
		);
	const shown = matching.slice(0, opts.limit);
	// Days taken as Stats counts them: null for a book without logs (an import,
	// whose start date is a stand-in) and for an estimated finish date.
	const stats = new Map(
		perBook(
			shown.map((b) => ({ ...b, status: b.status as 'finished' | 'abandoned' })),
			days,
			today
		).map((s) => [s.id, s])
	);
	return {
		books: shown.map((b) => ({
			...toLibraryBook(b),
			status: b.status as 'finished' | 'abandoned',
			finishedOn: b.finished_on,
			finishedOnEstimated: b.finished_on_estimated,
			daysTaken: b.finished_on_estimated ? null : (stats.get(b.id)?.daysTaken ?? null)
		})),
		total: matching.length
	};
}

export async function getReadingHistory(
	ctx: ToolContext,
	input: Input
): Promise<GetReadingHistoryOutput> {
	const since = optDate(input, 'since');
	const limit = optInt(input, 'limit', 1, 1000, 500);
	const books = await loadBooks(ctx.db, ['finished', 'abandoned']);
	const days = await loadProgress(ctx.db);
	return buildReadingHistory(books, days, { since, limit }, ctx.today);
}

// --- get_current_books -------------------------------------------------------

export function buildCurrentBooks(
	books: BookRow[],
	days: ProgressDay[],
	settings: ReaderSettings,
	today: ISODate
): GetCurrentBooksOutput {
	const reading = books
		.filter((b) => b.status === 'reading')
		.sort((a, b) => b.started_on.localeCompare(a.started_on) || a.id.localeCompare(b.id));
	return {
		books: reading.map((b) => {
			const s = summarize(
				b,
				days.filter((d) => d.book_id === b.id),
				today
			);
			const pagesLeft =
				b.total_pages !== null
					? Math.max(Math.round(((100 - s.current) / 100) * b.total_pages), 0)
					: null;
			const goal =
				b.goal_type === 'date'
					? { type: 'date' as const, date: b.goal_date, pagesPerDay: null }
					: b.goal_type === 'pace'
						? {
								type: 'pace' as const,
								date: null,
								// goal_pace is percent per day; pages only when the book has a count.
								pagesPerDay:
									b.goal_pace !== null && b.total_pages !== null
										? Math.round((b.goal_pace / 100) * b.total_pages)
										: null
							}
						: null;
			return {
				...toLibraryBook(b),
				startedOn: b.started_on,
				percent: Math.round(s.current),
				pagesLeft,
				dueDate: settings.libraryHolds ? b.due_date : null,
				goal,
				goalStatus: s.status
			};
		})
	};
}

export async function getCurrentBooks(ctx: ToolContext): Promise<GetCurrentBooksOutput> {
	const books = await loadBooks(ctx.db, ['reading']);
	const [days, settings] = await Promise.all([
		loadProgress(ctx.db, { bookIds: books.map((b) => b.id) }),
		loadReaderSettings(ctx.db)
	]);
	return buildCurrentBooks(books, days, settings, ctx.today);
}

// --- get_up_next -------------------------------------------------------------

export function buildUpNext(
	books: BookRow[],
	settings: ReaderSettings,
	opts: { limit: number; offset: number }
): GetUpNextOutput {
	const shelf = books.filter((b) => b.status === 'up_next');
	// The same order the app shows: ready holds pinned on top when library holds
	// are on, then the numbered priority order.
	const { ready, queue } = arrangeUpNext(shelf, settings.libraryHolds);
	const ordered = [
		...ready.map((b) => ({ b, rank: null })),
		...queue.map((b, i) => ({ b, rank: i + 1 }))
	];
	return {
		books: ordered.slice(opts.offset, opts.offset + opts.limit).map(({ b, rank }) => ({
			...toLibraryBook(b),
			rank,
			hold:
				settings.libraryHolds && b.hold_status
					? { status: b.hold_status, position: b.hold_position, expectedOn: b.hold_expected_on }
					: null
		})),
		total: ordered.length,
		settings: { libraryHolds: settings.libraryHolds, loanDays: settings.loanDays }
	};
}

export async function getUpNext(ctx: ToolContext, input: Input): Promise<GetUpNextOutput> {
	const limit = optInt(input, 'limit', 1, 1000, 50);
	const offset = optInt(input, 'offset', 0, 100_000, 0);
	const [books, settings] = await Promise.all([
		loadBooks(ctx.db, ['up_next']),
		loadReaderSettings(ctx.db)
	]);
	return buildUpNext(books, settings, { limit, offset });
}
