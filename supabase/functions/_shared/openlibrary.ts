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
}

interface Doc {
	key: string;
	title: string;
	author_name?: string[];
	cover_i?: number;
	number_of_pages_median?: number;
}

export function coverUrl(coverId: number, size: 'S' | 'M' | 'L' = 'M'): string {
	return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;
}

interface BookMetadata {
	cover_url: string | null;
	author: string | null;
	total_pages: number | null;
	external_id: string | null;
}

/**
 * The update for attaching a search result to an existing book: cover, author,
 * page count and Open Library ID, each only where the book has none.
 */
export function coverPatch(book: BookMetadata, r: BookResult): Partial<BookMetadata> {
	const patch: Partial<BookMetadata> = {};
	if (!book.cover_url && r.coverUrl) patch.cover_url = r.coverUrl;
	if (!book.author?.trim() && r.author) patch.author = r.author;
	if (!book.total_pages && r.pages) patch.total_pages = r.pages;
	if (!book.external_id) patch.external_id = r.externalId;
	return patch;
}

const FIELDS = 'key,title,author_name,cover_i,number_of_pages_median,isbn';

let requestHeaders: Record<string, string> = {};

/** Server-side only: identify the app to Open Library (browsers ignore User-Agent). */
export function configureOpenLibrary(opts: { userAgent: string }) {
	requestHeaders = { 'User-Agent': opts.userAgent };
}

async function search(params: Record<string, string>, signal?: AbortSignal): Promise<BookResult[]> {
	const url = new URL('https://openlibrary.org/search.json');
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	url.searchParams.set('fields', FIELDS);
	const res = await fetch(url, { signal, headers: requestHeaders });
	if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
	const body = (await res.json()) as { docs: Doc[] };
	return body.docs.map((d) => ({
		externalId: d.key,
		title: d.title,
		author: d.author_name?.[0] ?? null,
		coverUrl: d.cover_i ? coverUrl(d.cover_i) : null,
		pages: d.number_of_pages_median ?? null,
		authors: d.author_name ?? []
	}));
}

export async function searchBooks(query: string, signal?: AbortSignal): Promise<BookResult[]> {
	const q = query.trim();
	if (q.length < 2) return [];
	return search({ q, limit: '10' }, signal);
}

/** Exact lookup by ISBN (any edition of the work). */
export function searchByIsbn(isbn: string, signal?: AbortSignal): Promise<BookResult[]> {
	return search({ q: `isbn:${isbn}`, limit: '3' }, signal);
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
