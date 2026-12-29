/**
 * Finding the same book on Google Books, for its description: shared by the
 * public book page (api/b.ts) and the MCP server (src/lib/mcp/googleDetails.ts).
 * The key is the app's public one (it ships in the app's JavaScript and is
 * restricted to the Books API and our site), so requests name the site as
 * referrer. Callers read the key and do the fetching.
 */
import {
	googleQueryFor,
	parseGoogleSearch,
	pickGoogleMatch,
	type GoogleVolume
} from './publicBook.ts';

export const GOOGLE_BOOKS_API = 'https://www.googleapis.com/books/v1';
// The key is restricted to our website: server requests name the site as referrer.
export const SITE_REFERER = 'https://prettygoodreads.vercel.app/';
export const GOOGLE_HEADERS = { Referer: SITE_REFERER, Accept: 'application/json' };

/** A Google Books API URL with the key. country: Google refuses some server requests it can't place. */
export function googleBooksUrl(path: string, params: Record<string, string>, key: string): string {
	const q = new URLSearchParams({ ...params, country: 'US', key });
	return `${GOOGLE_BOOKS_API}${path}?${q}`;
}

/** volumes?q=… search parameters for one book. */
export const googleSearchParams = (q: string): Record<string, string> => ({
	q,
	maxResults: '5',
	printType: 'books'
});

/**
 * The Google volume that is this book: searched by ISBN when there is one,
 * then (if the ISBN missed) once more by title and author, matched with
 * pickGoogleMatch's strict rules. `search` runs a volumes query and returns
 * its JSON, or null when there's no key. Errors from `search` propagate.
 */
export async function findGoogleVolume(
	book: { title: string; authors: string[]; isbns: string[] },
	search: (q: string) => Promise<unknown> | null,
	descriptionMax = 400
): Promise<GoogleVolume | null> {
	const req = search(googleQueryFor(book));
	if (!req) return null;
	let match = pickGoogleMatch(parseGoogleSearch(await req, descriptionMax), book);
	// The ISBN missed: one more try by title and author.
	if (!match && book.isbns.length) {
		const byTitle = search(googleQueryFor({ ...book, isbns: [] }));
		if (byTitle) match = pickGoogleMatch(parseGoogleSearch(await byTitle, descriptionMax), book);
	}
	return match;
}
