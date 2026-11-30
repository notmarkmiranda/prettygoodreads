/**
 * Book search for the app: Open Library first, Google Books as the backup
 * (when a key is configured). Typing or pasting an ISBN looks up that edition.
 */
import { PUBLIC_GOOGLE_BOOKS_KEY } from '$app/env/public';
import { lookupIsbn, searchBooks, type BookResult } from './openlibrary.ts';
import { searchGoogle } from './googlebooks.ts';
import { parseIsbn } from './isbn.ts';
import { mergeResults, rankByQuery } from './searchMerge.ts';

const googleKey = PUBLIC_GOOGLE_BOOKS_KEY;

/** Run both sources; fail only if every source failed. */
async function both(
	primary: Promise<BookResult[]>,
	backup: Promise<BookResult[]> | null
): Promise<BookResult[]> {
	const [a, b] = await Promise.allSettled([primary, backup ?? Promise.resolve([])]);
	for (const r of [a, b])
		if (r.status === 'rejected' && (r.reason as Error)?.name === 'AbortError') throw r.reason;
	if (a.status === 'rejected' && (b.status === 'rejected' || !backup)) throw a.reason;
	return mergeResults(
		a.status === 'fulfilled' ? a.value : [],
		b.status === 'fulfilled' ? b.value : []
	);
}

export async function findBooks(query: string, signal?: AbortSignal): Promise<BookResult[]> {
	const q = query.trim();
	if (q.length < 2) return [];
	const isbn = parseIsbn(q);
	if (isbn) {
		const found = await both(
			lookupIsbn(isbn, { importMissing: true, signal }),
			googleKey ? searchGoogle(`isbn:${isbn}`, googleKey, { limit: 3, signal }) : null
		);
		return found.map((r) => ({ ...r, isbn: r.isbn ?? isbn }));
	}
	const found = await both(
		searchBooks(q, signal),
		googleKey ? searchGoogle(q, googleKey, { limit: 8, signal }) : null
	);
	return rankByQuery(found, q);
}
