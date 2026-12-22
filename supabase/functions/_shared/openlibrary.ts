// GENERATED from src/lib/openlibrary.ts by scripts/sync-functions-shared.mjs. Do not edit.
/** Book search via Open Library (no API key). Spec section 5. */

export interface BookResult {
	externalId: string;
	title: string;
	author: string | null;
	coverUrl: string | null;
	pages: number | null;
	/** Every listed author, for match checks. */
	authors: string[];
	/** ISBN-13, when the result is a specific edition (ISBN lookups, Google Books). */
	isbn?: string | null;
	/** Open Library subjects (raw, noisy), for tag suggestions (src/lib/subjects.ts). */
	subjects?: string[];
	/** First publication year, from the search index. */
	firstPublishYear?: number | null;
	/** The work's ISBN-13s from the search index (every edition), for "already have it" checks. */
	isbns?: string[];
	/** Google Books categories ("Fiction / Science Fiction / General"). */
	categories?: string[];
	/** The same book's Google Books volume ID, when a Google result merged into this one. */
	googleId?: string;
}

interface Doc {
	key: string;
	title: string;
	author_name?: string[];
	cover_i?: number;
	subject?: string[];
	number_of_pages_median?: number;
	first_publish_year?: number;
	isbn?: string[];
}

export function coverUrl(coverId: number, size: 'S' | 'M' | 'L' = 'M'): string {
	return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;
}

interface BookMetadata {
	cover_url: string | null;
	author: string | null;
	total_pages: number | null;
	external_id: string | null;
	isbn?: string | null;
}

/**
 * The update for attaching a search result to an existing book: cover, author,
 * page count, ID and ISBN, each only where the book has none.
 */
export function coverPatch(book: BookMetadata, r: BookResult): Partial<BookMetadata> {
	const patch: Partial<BookMetadata> = {};
	if (!book.cover_url && r.coverUrl) patch.cover_url = r.coverUrl;
	if (!book.author?.trim() && r.author) patch.author = r.author;
	if (!book.total_pages && r.pages) patch.total_pages = r.pages;
	if (!book.external_id) patch.external_id = r.externalId;
	if (!book.isbn && r.isbn) patch.isbn = r.isbn;
	return patch;
}

const FIELDS =
	'key,title,author_name,cover_i,number_of_pages_median,isbn,subject,first_publish_year';

let requestHeaders: Record<string, string> = {};
let timeoutMs = 0;

/**
 * Server-side only: identify the app to Open Library (browsers ignore
 * User-Agent) and give each request a time limit, so a stalled request fails
 * instead of hanging the batch.
 */
export function configureOpenLibrary(opts: { userAgent: string; timeoutMs?: number }) {
	requestHeaders = { 'User-Agent': opts.userAgent };
	timeoutMs = opts.timeoutMs ?? 0;
}

const withTimeout = (signal?: AbortSignal) =>
	signal ?? (timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined);

async function search(params: Record<string, string>, signal?: AbortSignal): Promise<BookResult[]> {
	const url = new URL('https://openlibrary.org/search.json');
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	url.searchParams.set('fields', FIELDS);
	const res = await fetch(url, { signal: withTimeout(signal), headers: requestHeaders });
	if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
	const body = (await res.json()) as { docs: Doc[] };
	return body.docs.map((d) => ({
		externalId: d.key,
		title: d.title,
		author: d.author_name?.[0] ?? null,
		coverUrl: d.cover_i ? coverUrl(d.cover_i) : null,
		pages: d.number_of_pages_median ?? null,
		authors: d.author_name ?? [],
		subjects: (d.subject ?? []).slice(0, 40),
		firstPublishYear: d.first_publish_year ?? null,
		isbns: (d.isbn ?? []).filter((i) => /^97[89]\d{10}$/.test(i)).slice(0, 200)
	}));
}

export async function searchBooks(
	query: string,
	signal?: AbortSignal,
	limit = 10
): Promise<BookResult[]> {
	const q = query.trim();
	if (q.length < 2) return [];
	return search({ q, limit: String(limit) }, signal);
}

/** Exact lookup by ISBN (any edition of the work) in the search index. */
export function searchByIsbn(isbn: string, signal?: AbortSignal): Promise<BookResult[]> {
	return search({ q: `isbn:${isbn}`, limit: '3' }, signal);
}

interface BooksApiEntry {
	key: string;
	title: string;
	subtitle?: string;
	authors?: { name: string }[];
	number_of_pages?: number;
	cover?: { small?: string; medium?: string; large?: string };
	subjects?: { name: string }[];
}

/** Open Library's Books API: one edition by ISBN, read from the catalog rather than the search index. */
async function booksApi(isbn: string, signal?: AbortSignal): Promise<BookResult | null> {
	const url = new URL('https://openlibrary.org/api/books');
	url.searchParams.set('bibkeys', `ISBN:${isbn}`);
	url.searchParams.set('format', 'json');
	url.searchParams.set('jscmd', 'data');
	const res = await fetch(url, { signal: withTimeout(signal), headers: requestHeaders });
	if (!res.ok) throw new Error(`Open Library lookup failed (${res.status})`);
	const e = ((await res.json()) as Record<string, BooksApiEntry>)[`ISBN:${isbn}`];
	if (!e) return null;
	const authors = (e.authors ?? []).map((a) => a.name);
	const cover = e.cover?.medium ?? e.cover?.large ?? e.cover?.small ?? null;
	return {
		externalId: e.key,
		title: e.title,
		author: authors[0] ?? null,
		coverUrl: cover ? cover.replace(/^http:/, 'https:') : null,
		pages: e.number_of_pages ?? null,
		authors,
		isbn,
		subjects: (e.subjects ?? []).map((s) => s.name).slice(0, 40)
	};
}

/**
 * Find an edition by ISBN-13. The search index lags new releases by weeks or
 * months, so this falls back to the catalog, and (with `importMissing`) asks
 * Open Library's /isbn/ endpoint, which imports books it doesn't have yet
 * from its partner sources, then reads the catalog again.
 */
export async function lookupIsbn(
	isbn: string,
	opts: { importMissing?: boolean; signal?: AbortSignal } = {}
): Promise<BookResult[]> {
	const { signal } = opts;
	const hits = await searchByIsbn(isbn, signal);
	if (hits.length) return hits.map((h) => ({ ...h, isbn }));
	const found = await booksApi(isbn, signal);
	if (found || !opts.importMissing) return found ? [found] : [];
	try {
		const res = await fetch(`https://openlibrary.org/isbn/${isbn}.json`, {
			signal: withTimeout(signal),
			headers: requestHeaders
		});
		if (!res.ok) return [];
	} catch (e) {
		if ((e as Error).name === 'AbortError') throw e;
		return [];
	}
	const imported = await booksApi(isbn, signal);
	return imported ? [imported] : [];
}

/** Fielded title + author search, for matching an existing book. */
export function searchByTitleAuthor(
	title: string,
	author: string | null,
	signal?: AbortSignal
): Promise<BookResult[]> {
	const params: Record<string, string> = { title, limit: '5' };
	if (author) params.author = author;
	return search(params, signal);
}
