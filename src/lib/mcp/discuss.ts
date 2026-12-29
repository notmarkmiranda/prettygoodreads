/**
 * get_library_book and get_discussions: what Discuss needs. Both read as the
 * reader (owner-only rows), so another reader's book or discussion simply
 * isn't there. Open Library details are best effort, with Google Books as the
 * fallback for the description: when they are slow or down, those fields are
 * null and the tool still answers.
 */
import type { GetDiscussionsOutput, GetLibraryBookOutput } from '../contracts/mcp.ts';
import { currentPercent } from '../progress.ts';
import { lookupIsbn, searchBooks, type BookResult } from '../openlibrary.ts';
import { parseIsbn } from '../isbn.ts';
import { suggestTags } from '../subjects.ts';
import { discussPercent, lastMessages, parseMessages, RECENT_MESSAGES } from '../discuss.ts';
import {
	BOOK_COLUMNS,
	loadProgress,
	toBookRow,
	toLibraryBook,
	workOf,
	type BookRow
} from './db.ts';
import { check, McpFailure } from './errors.ts';
import { optInt, type Input } from './input.ts';
import { MAX_SUBJECTS, workDescription, workId } from './candidates.ts';
import type { ToolContext } from './context.ts';
import { withGoogleFallback } from './googleDetails.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A reading.books id; a malformed one is bad_input (not a database error). */
export function bookIdInput(input: Input, required: true): string;
export function bookIdInput(input: Input, required: false): string | null;
export function bookIdInput(input: Input, required: boolean): string | null {
	const v = input?.bookId;
	if (v === undefined || v === null) {
		if (required) throw new McpFailure('bad_input', 'bookId is required.');
		return null;
	}
	if (typeof v !== 'string' || !UUID.test(v.trim()))
		throw new McpFailure('bad_input', 'bookId must be a book id (a UUID).');
	return v.trim().toLowerCase();
}

// --- get_library_book --------------------------------------------------------

export interface OpenLibraryDetails {
	firstPublishYear: number | null;
	description: string | null;
	subjects: string[];
	/** ISBN-13s Open Library knows for the work (for the Google Books lookup). */
	isbns?: string[];
}

export type BookDetails = Omit<OpenLibraryDetails, 'isbns'> & {
	descriptionSource: 'openlibrary' | 'googlebooks' | null;
};

const NO_DETAILS: OpenLibraryDetails = { firstPublishYear: null, description: null, subjects: [] };

/**
 * First publish year, description and subjects from Open Library, by the
 * book's matched work, else its ISBN. Never throws: any failure gives nulls.
 */
export async function openLibraryDetails(
	b: Pick<BookRow, 'open_library_id' | 'external_id' | 'isbn'>,
	signal?: AbortSignal
): Promise<OpenLibraryDetails> {
	try {
		let hit: BookResult | undefined;
		const work = workOf(b);
		const id = work ? workId(work) : null;
		if (id) {
			const hits = await searchBooks(`key:/works/${id}`, signal, 1).catch(() => []);
			hit = hits.find((h) => h.externalId === `/works/${id}`);
		} else {
			const isbn = b.isbn ? parseIsbn(b.isbn) : null;
			if (!isbn) return NO_DETAILS;
			hit = (await lookupIsbn(isbn, { signal }).catch(() => []))[0];
		}
		const descId = id ?? (hit ? workId(hit.externalId) : null);
		const description = descId ? await workDescription(descId, signal).catch(() => null) : null;
		const isbns = [hit?.isbn, ...(hit?.isbns ?? [])].filter((i): i is string => !!i);
		return {
			firstPublishYear: hit?.firstPublishYear ?? null,
			description,
			// Cleaned the same way as search_candidates' subjects.
			subjects: hit ? suggestTags([{ subjects: hit.subjects ?? [] }], [], [], MAX_SUBJECTS) : [],
			...(isbns.length ? { isbns } : {})
		};
	} catch (e) {
		console.error('mcp: Open Library details failed', String(e));
		return NO_DETAILS;
	}
}

/**
 * Open Library's details, with Google Books' description (and categories as
 * subjects) when Open Library has no description. Matched on Google by the
 * book's ISBN, then title and author. Never throws.
 */
export async function bookDetails(
	b: Pick<BookRow, 'open_library_id' | 'external_id' | 'isbn' | 'title' | 'author'>,
	signal?: AbortSignal
): Promise<BookDetails> {
	const { isbns: olIsbns = [], ...ol } = await openLibraryDetails(b, signal);
	const own = b.isbn ? parseIsbn(b.isbn) : null;
	const isbns = [...new Set([own, ...olIsbns].filter((i): i is string => !!i))];
	const text = await withGoogleFallback(
		ol,
		{ title: b.title, authors: b.author ? [b.author] : [], isbns },
		signal
	);
	return { firstPublishYear: ol.firstPublishYear, ...text };
}

export function buildLibraryBook(
	b: BookRow,
	current: number,
	details: BookDetails
): GetLibraryBookOutput {
	return {
		book: {
			...toLibraryBook(b),
			status: b.status,
			percent: discussPercent(b.status, current),
			// An Up next book's start date is only a placeholder.
			startedOn: b.status === 'up_next' ? null : b.started_on,
			finishedOn: b.status === 'finished' || b.status === 'abandoned' ? b.finished_on : null,
			...details
		}
	};
}

export async function getLibraryBook(
	ctx: ToolContext,
	input: Input
): Promise<GetLibraryBookOutput> {
	const bookId = bookIdInput(input, true);
	const row = check(
		await ctx.db.from('books').select(BOOK_COLUMNS).eq('id', bookId).maybeSingle(),
		'book'
	) as Record<string, unknown> | null;
	// Another reader's book looks exactly like one that doesn't exist.
	if (!row) throw new McpFailure('not_found', 'No such book in your library.');
	const b = toBookRow(row);
	const [days, details] = await Promise.all([
		b.status === 'reading' || b.status === 'abandoned'
			? loadProgress(ctx.db, { bookIds: [b.id] })
			: Promise.resolve([]),
		bookDetails(b, ctx.signal)
	]);
	return buildLibraryBook(b, currentPercent(b, days), details);
}

// --- get_discussions ---------------------------------------------------------

/** One reading.discussions row with its book's title and author (embedded). */
export function toDiscussion(
	r: Record<string, unknown>,
	trim: number | null
): GetDiscussionsOutput['discussions'][number] {
	const book = (r.books ?? {}) as { title?: unknown; author?: unknown };
	const messages = parseMessages(r.messages);
	return {
		bookId: r.book_id as string,
		title: typeof book.title === 'string' ? book.title : '',
		author: typeof book.author === 'string' ? book.author : null,
		updatedAt: r.updated_at as string,
		messages: trim === null ? messages : lastMessages(messages, trim)
	};
}

const DISCUSSION_COLUMNS = 'id,book_id,messages,updated_at,books(title,author)';

export async function getDiscussions(
	ctx: ToolContext,
	input: Input
): Promise<GetDiscussionsOutput> {
	const bookId = bookIdInput(input, false);
	const limit = optInt(input, 'limit', 1, 20, 5);
	const q = ctx.db.from('discussions').select(DISCUSSION_COLUMNS);
	// One discussion per reader per book (a unique key), so bookId gives 0 or 1.
	const rows = check(
		bookId
			? await q.eq('book_id', bookId).order('id').range(0, 0)
			: await q
					.order('updated_at', { ascending: false })
					.order('id')
					.range(0, limit - 1),
		'discussions'
	) as Record<string, unknown>[];
	return {
		discussions: rows
			.slice(0, bookId ? 1 : limit)
			.map((r) => toDiscussion(r, bookId ? null : RECENT_MESSAGES))
	};
}
