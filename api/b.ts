/**
 * Public book pages, rewritten here by vercel.json:
 *   GET /b/ol-<Open Library work ID>   GET /b/g-<Google Books volume ID>
 *   GET /b/<work ID> (old links)       → 301 to /b/ol-<work ID>
 *   GET /b?q=<search>                  → Open Library search results
 * Returns full HTML with Open Graph tags, so link previews work without
 * JavaScript.
 *
 * Stores nothing: no Supabase. The only setting read is the app's public
 * Google Books key (it already ships in the app's JavaScript and is restricted
 * to the Books API and our site). The CDN cache is the only copy.
 * All parsing and HTML building lives in src/lib/publicBook.ts (unit-tested).
 */
import {
	googleQueryFor,
	googleToPublicBook,
	parseAuthor,
	parseBookSlug,
	parseGoogleSearch,
	parseGoogleVolume,
	parseSearch,
	parseWork,
	pickGoogleMatch,
	renderBookPage,
	renderErrorPage,
	renderSearchPage,
	toPublicBook,
	SEARCH_FIELDS,
	type GoogleVolume,
	type ParsedWork,
	type SearchHit
} from '../src/lib/publicBook';

export const config = { runtime: 'edge' };

// A generic client name for Open Library; no personal details.
const OL_HEADERS = {
	'User-Agent': 'GoodPages/1.0 (+https://goodpages.app)',
	Accept: 'application/json'
};
const OL = 'https://openlibrary.org';
const GOOGLE = 'https://www.googleapis.com/books/v1';
// The key is restricted to our website: server requests name the site as referrer.
const SITE_REFERER = 'https://prettygoodreads.vercel.app/';

const CACHE_OK = 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800';
// A page built without a description (record blocked, Google out of quota): refresh sooner.
const CACHE_PARTIAL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
const CACHE_NOT_FOUND = 'public, max-age=60, s-maxage=600';
const CACHE_ERROR = 'public, max-age=0, s-maxage=60';

const SECURITY = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	// No scripts at all. Images: Open Library covers (which redirect to the
	// Internet Archive's storage) and Google Books covers. Forms post here.
	'Content-Security-Policy':
		"default-src 'none'; img-src https://covers.openlibrary.org https://archive.org https://*.archive.org https://books.google.com https://*.googleusercontent.com; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};

function html(body: string, status: number, cache: string): Response {
	return new Response(body, {
		status,
		headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache, ...SECURITY }
	});
}

const redirect = (location: string) =>
	new Response(null, { status: 301, headers: { Location: location, 'Cache-Control': CACHE_OK } });

class NotFound extends Error {}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
	const res = await fetch(url, { headers, signal: AbortSignal.timeout(6000) });
	if (res.status === 404) throw new NotFound(url);
	if (!res.ok) throw new Error(`${new URL(url).host} ${res.status} for ${new URL(url).pathname}`);
	return res.json();
}

const ol = (path: string) => getJson(`${OL}${path}`, OL_HEADERS);

/** A Google Books request with the public key; null when there's no key. */
function google(path: string, params: Record<string, string> = {}): Promise<unknown> | null {
	const key = process.env.PUBLIC_GOOGLE_BOOKS_KEY;
	if (!key) return null;
	// country: Google refuses some server requests it can't place in a country.
	const q = new URLSearchParams({ ...params, country: 'US', key });
	return getJson(`${GOOGLE}${path}?${q}`, { Referer: SITE_REFERER, Accept: 'application/json' });
}

/**
 * The work record. /works/<id>.json is refused to some hosting networks, so
 * fall back to the older /api/get lookup, which returns the same record.
 */
async function getWorkRecord(id: string): Promise<unknown> {
	try {
		return await ol(`/works/${id}.json`);
	} catch (e) {
		if (e instanceof NotFound) throw e;
		const res = (await ol(`/api/get?key=/works/${id}`)) as { status?: string; result?: unknown };
		if (res?.status !== 'ok') throw new NotFound(id);
		return res.result;
	}
}

/** The same book on Google Books, for its description; null if none or no quota. */
async function findOnGoogle(book: {
	title: string;
	authors: string[];
	isbns: string[];
}): Promise<GoogleVolume | null> {
	try {
		const req = google('/volumes', {
			q: googleQueryFor(book),
			maxResults: '5',
			printType: 'books'
		});
		if (!req) return null;
		let match = pickGoogleMatch(parseGoogleSearch(await req), book);
		// The ISBN missed: one more try by title and author.
		if (!match && book.isbns.length) {
			const byTitle = google('/volumes', {
				q: googleQueryFor({ ...book, isbns: [] }),
				maxResults: '5',
				printType: 'books'
			});
			if (byTitle) match = pickGoogleMatch(parseGoogleSearch(await byTitle), book);
		}
		return match;
	} catch (e) {
		console.error('public book page: Google Books unavailable', String(e));
		return null;
	}
}

async function openLibraryPage(id: string, origin: string): Promise<Response> {
	// The search index gives the title, authors, year, cover and ISBNs. The full
	// work record adds a description, but Open Library refuses it to some hosting
	// networks, so the description usually comes from Google Books instead.
	const params = new URLSearchParams({ q: `key:/works/${id}`, fields: SEARCH_FIELDS, limit: '1' });
	const [hit, record] = await Promise.all([
		ol(`/search.json?${params}`)
			.then((j): SearchHit | null => parseSearch(j).find((h) => h.id === id) ?? null)
			.catch((e): 'error' => {
				console.error('public book page: search failed', id, String(e));
				return 'error';
			}),
		getWorkRecord(id)
			.then((j): ParsedWork | null => parseWork(j))
			.catch((e): 'missing' | 'error' => {
				if (e instanceof NotFound) return 'missing';
				console.error('public book page: work record unavailable', id, String(e));
				return 'error';
			})
	]);
	const work = typeof record === 'object' ? record : null;
	const found = typeof hit === 'object' ? hit : null;

	if (work?.redirectTo) return redirect(`/b/ol-${work.redirectTo}`);
	if (!found && !work) {
		// Missing only when Open Library said so on both counts; otherwise an outage.
		return hit === null && (record === 'missing' || record === null)
			? html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND)
			: html(renderErrorPage(origin, "Couldn't load this book"), 503, CACHE_ERROR);
	}

	// Author names come from the index; fetch the author records only when it has none.
	const authors =
		found?.authors.length || !work
			? []
			: await Promise.all(
					work.authorKeys.slice(0, 3).map((key) =>
						ol(`${key}.json`)
							.then(parseAuthor)
							.catch(() => null)
					)
				);
	const title = work?.title || found?.title || '';
	const names = [...authors.filter((a): a is string => !!a), ...(found?.authors ?? [])];
	const googleMatch = work?.description
		? null
		: await findOnGoogle({ title, authors: names, isbns: found?.isbns ?? [] });

	const book = toPublicBook(id, work, authors, found, googleMatch);
	if (!book) return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
	return html(renderBookPage(book, origin), 200, book.description ? CACHE_OK : CACHE_PARTIAL);
}

async function googlePage(id: string, origin: string): Promise<Response> {
	try {
		const req = google(`/volumes/${id}`);
		if (!req) throw new Error('no Google Books key');
		const volume = parseGoogleVolume(await req);
		if (!volume || volume.id !== id) {
			return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
		}
		return html(renderBookPage(googleToPublicBook(volume), origin), 200, CACHE_OK);
	} catch (e) {
		if (e instanceof NotFound) {
			return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
		}
		// Includes running out of quota: try again in a minute.
		console.error('public book page: Google Books failed', id, String(e));
		return html(renderErrorPage(origin, "Couldn't load this book"), 503, CACHE_ERROR);
	}
}

export default async function handler(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const origin = url.origin;
	const slug = url.searchParams.get('id');

	// /b?q=…: search, results link to their public pages.
	if (slug === null) {
		const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
		if (!q) return html(renderSearchPage('', [], origin), 200, CACHE_OK);
		try {
			const params = new URLSearchParams({ q, fields: SEARCH_FIELDS, limit: '12' });
			const hits = parseSearch(await ol(`/search.json?${params}`));
			return html(renderSearchPage(q, hits, origin), 200, 'public, max-age=60, s-maxage=3600');
		} catch (e) {
			console.error('public book search: Open Library failed', String(e));
			return html(renderErrorPage(origin, "Couldn't search right now"), 503, CACHE_ERROR);
		}
	}

	// Validate before any fetch.
	const parsed = parseBookSlug(slug);
	if (!parsed) return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
	if (parsed.legacy) return redirect(`/b/ol-${parsed.ref.id}`);
	return parsed.ref.source === 'ol'
		? openLibraryPage(parsed.ref.id, origin)
		: googlePage(parsed.ref.id, origin);
}
