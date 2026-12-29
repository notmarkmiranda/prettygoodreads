/**
 * search_candidates and get_book: books on Open Library (get_book falls back
 * to Google Books for a missing description). Every string that comes back
 * from Open Library or Google is untrusted data (the agent is told so in the
 * tool descriptions); nothing here interprets it.
 */
import type { Candidate, GetBookOutput, SearchCandidatesOutput } from '../contracts/mcp.ts';
import { lookupIsbn, searchBooks, type BookResult } from '../openlibrary.ts';
import { parseWork } from '../publicBook.ts';
import { parseIsbn } from '../isbn.ts';
import { suggestTags } from '../subjects.ts';
import { bookKey } from './bookKey.ts';
import { loadBooks, workOf, type BookRow } from './db.ts';
import { McpFailure } from './errors.ts';
import { optInt, optString, type Input } from './input.ts';
import type { ToolContext } from './context.ts';
import { AI_DESCRIPTION_MAX, withGoogleFallback } from './googleDetails.ts';

/** How the reader's library is matched: work, ISBN, or the ratings title+author key. */
export interface LibraryIndex {
	works: Set<string>;
	isbns: Set<string>;
	keys: Set<string>;
}

export function libraryIndex(books: BookRow[]): LibraryIndex {
	const idx: LibraryIndex = { works: new Set(), isbns: new Set(), keys: new Set() };
	for (const b of books) {
		const work = workOf(b);
		if (work) idx.works.add(work);
		if (b.isbn) idx.isbns.add(parseIsbn(b.isbn) ?? b.isbn);
		const k = bookKey(b.title, b.author);
		if (k) idx.keys.add(k);
	}
	return idx;
}

export function inLibrary(r: BookResult, idx: LibraryIndex): boolean {
	if (idx.works.has(r.externalId)) return true;
	const isbns = [r.isbn, ...(r.isbns ?? [])].filter((i): i is string => !!i);
	if (isbns.some((i) => idx.isbns.has(i))) return true;
	const k = bookKey(r.title, r.author);
	return k !== null && idx.keys.has(k);
}

/** At most this many cleaned subjects per candidate. */
export const MAX_SUBJECTS = 10;

export function toCandidate(r: BookResult, idx: LibraryIndex): Candidate {
	return {
		openLibraryId: r.externalId,
		title: r.title,
		author: r.author,
		firstPublishYear: r.firstPublishYear ?? null,
		pages: r.pages,
		isbn: r.isbn ?? null,
		coverUrl: r.coverUrl,
		// Cleaned the same way as suggested tags (src/lib/subjects.ts).
		subjects: suggestTags([{ subjects: r.subjects ?? [] }], [], [], MAX_SUBJECTS),
		inLibrary: inLibrary(r, idx)
	};
}

async function upstream<T>(what: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (e) {
		console.error(`mcp: Open Library ${what} failed`, String(e));
		throw new McpFailure('upstream', `Open Library ${what} failed. Try again shortly.`);
	}
}

export async function searchCandidates(
	ctx: ToolContext,
	input: Input
): Promise<SearchCandidatesOutput> {
	const query = optString(input, 'query', 200);
	if (!query || query.length < 2) {
		throw new McpFailure('bad_input', 'query must be at least 2 characters.');
	}
	const limit = optInt(input, 'limit', 1, 20, 10);
	const [results, books] = await Promise.all([
		upstream('search', () => searchBooks(query, ctx.signal, limit)),
		loadBooks(ctx.db)
	]);
	const idx = libraryIndex(books);
	const top = await fillPages(results.slice(0, limit), ctx.signal);
	return { results: top.map((r) => toCandidate(r, idx)) };
}

// --- get_book ----------------------------------------------------------------

const OL = 'https://openlibrary.org';
const OL_HEADERS = {
	'User-Agent': 'GoodPages/1.0 (+https://goodpages.app)',
	Accept: 'application/json'
};

/** "/works/OL82563W" or "OL82563W" → "OL82563W"; null when it isn't a work ID. */
export function workId(v: string): string | null {
	const id = v.trim().replace(/^\/works\//, '');
	return /^OL\d+W$/.test(id) ? id : null;
}

/**
 * The work's description, or null. /works/<id>.json is refused to some hosting
 * networks, so fall back to the older /api/get lookup (as api/b.ts does).
 */
export async function workDescription(id: string, signal?: AbortSignal): Promise<string | null> {
	const get = async (path: string) => {
		const res = await fetch(`${OL}${path}`, {
			headers: OL_HEADERS,
			signal: signal ?? AbortSignal.timeout(8000)
		});
		if (res.status === 404) return null;
		if (!res.ok) throw new Error(`Open Library ${res.status}`);
		return res.json();
	};
	let record: unknown;
	try {
		record = await get(`/works/${id}.json`);
	} catch {
		const r = (await get(`/api/get?key=/works/${id}`)) as {
			status?: string;
			result?: unknown;
		} | null;
		record = r?.status === 'ok' ? r.result : null;
	}
	return parseWork(record, AI_DESCRIPTION_MAX)?.description || null;
}

// --- Page counts from other editions -------------------------------------------

/** At most this many search results get an extra editions lookup. */
export const MAX_PAGE_LOOKUPS = 5;
/** Editions read per lookup (one request). */
const EDITIONS_LIMIT = 50;

/**
 * The median page count of the editions that have one (rounded), or null.
 * Implausible counts (not a whole number from 1 to 10,000) are ignored.
 */
export function editionPages(entries: unknown): number | null {
	if (!Array.isArray(entries)) return null;
	const counts = entries
		.map((e) => (e as { number_of_pages?: unknown } | null)?.number_of_pages)
		.filter((n): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 10_000)
		.sort((a, b) => a - b);
	if (!counts.length) return null;
	const mid = Math.floor(counts.length / 2);
	return counts.length % 2 ? counts[mid] : Math.round((counts[mid - 1] + counts[mid]) / 2);
}

/** A work's page count from its editions (/works/<id>/editions.json), or null on any failure. */
export async function pagesFromEditions(id: string, signal?: AbortSignal): Promise<number | null> {
	try {
		const res = await fetch(
			`${OL}/works/${id}/editions.json?limit=${EDITIONS_LIMIT}&fields=number_of_pages`,
			{ headers: OL_HEADERS, signal: signal ?? AbortSignal.timeout(8000) }
		);
		if (!res.ok) return null;
		return editionPages(((await res.json()) as { entries?: unknown } | null)?.entries);
	} catch {
		return null;
	}
}

/**
 * Fills `pages` from other editions for results Open Library gave none, in
 * parallel, for at most the first `max` such results. The rest are unchanged.
 */
export async function fillPages(
	results: BookResult[],
	signal?: AbortSignal,
	max = MAX_PAGE_LOOKUPS
): Promise<BookResult[]> {
	let budget = max;
	return Promise.all(
		results.map(async (r) => {
			if (r.pages) return r;
			const id = workId(r.externalId);
			if (!id || budget <= 0) return r;
			budget--;
			const pages = await pagesFromEditions(id, signal);
			return pages ? { ...r, pages } : r;
		})
	);
}

export async function getBook(ctx: ToolContext, input: Input): Promise<GetBookOutput> {
	const rawId = optString(input, 'openLibraryId', 100);
	const rawIsbn = optString(input, 'isbn', 40);
	if (!rawId && !rawIsbn) throw new McpFailure('bad_input', 'Give openLibraryId or isbn.');

	let hit: BookResult | undefined;
	if (rawId) {
		const id = workId(rawId);
		if (!id) throw new McpFailure('bad_input', 'openLibraryId must look like /works/OL82563W.');
		const hits = await upstream('search', () => searchBooks(`key:/works/${id}`, ctx.signal, 1));
		hit = hits.find((h) => h.externalId === `/works/${id}`);
	} else {
		const isbn = parseIsbn(rawIsbn!);
		if (!isbn) throw new McpFailure('bad_input', 'isbn must be a valid ISBN-10 or ISBN-13.');
		hit = (await upstream('lookup', () => lookupIsbn(isbn, { signal: ctx.signal })))[0];
		if (hit) hit = { ...hit, isbn };
	}
	if (!hit) throw new McpFailure('not_found', 'Open Library has no such book.');

	const id = workId(hit.externalId);
	const [description, books, [filled]] = await Promise.all([
		id ? workDescription(id, ctx.signal).catch(() => null) : Promise.resolve(null),
		loadBooks(ctx.db),
		fillPages([hit], ctx.signal, 1)
	]);
	const candidate = toCandidate(filled, libraryIndex(books));
	const isbns = [hit.isbn, ...(hit.isbns ?? [])].filter((i): i is string => !!i);
	const text = await withGoogleFallback(
		{ description, subjects: candidate.subjects },
		{
			title: hit.title,
			authors: hit.authors.length ? hit.authors : hit.author ? [hit.author] : [],
			isbns: [...new Set(isbns)]
		},
		ctx.signal
	);
	return { book: { ...candidate, ...text } };
}
