/**
 * Public book pages: GET /b/<work ID> (and /b?q=<search>), rewritten here by
 * vercel.json. Fetches the book from Open Library and returns full HTML with
 * Open Graph tags, so link previews work without JavaScript.
 *
 * Stores nothing: no Supabase, no env secrets. The CDN cache is the only copy.
 * All parsing and HTML building lives in src/lib/publicBook.ts (unit-tested).
 */
import {
	isWorkId,
	parseAuthor,
	parseSearch,
	parseWork,
	renderBookPage,
	renderErrorPage,
	renderSearchPage,
	toPublicBook,
	SEARCH_FIELDS,
	type ParsedWork,
	type SearchHit
} from '../src/lib/publicBook';

export const config = { runtime: 'edge' };

// A generic client name for Open Library; no personal details.
const HEADERS = {
	'User-Agent': 'GoodPages/1.0 (+https://goodpages.app)',
	Accept: 'application/json'
};
const OL = 'https://openlibrary.org';

const CACHE_OK = 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800';
// A page built without the work record (no description): refresh sooner.
const CACHE_PARTIAL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
const CACHE_NOT_FOUND = 'public, max-age=60, s-maxage=600';
const CACHE_ERROR = 'public, max-age=0, s-maxage=60';

const SECURITY = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	// No scripts at all; images only from Open Library's covers, which redirect to
	// the Internet Archive's storage (archive.org and its ia*.us.archive.org hosts);
	// forms post here.
	'Content-Security-Policy':
		"default-src 'none'; img-src https://covers.openlibrary.org https://archive.org https://*.archive.org; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};

function html(body: string, status: number, cache: string): Response {
	return new Response(body, {
		status,
		headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache, ...SECURITY }
	});
}

class NotFound extends Error {}

async function getJson(path: string): Promise<unknown> {
	const res = await fetch(`${OL}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
	if (res.status === 404) throw new NotFound(path);
	if (!res.ok) throw new Error(`Open Library ${res.status} for ${path.split('?')[0]}`);
	return res.json();
}

/**
 * The work record. /works/<id>.json is refused to some hosting networks, so
 * fall back to the older /api/get lookup, which returns the same record.
 */
async function getWorkRecord(id: string): Promise<unknown> {
	try {
		return await getJson(`/works/${id}.json`);
	} catch (e) {
		if (e instanceof NotFound) throw e;
		const res = (await getJson(`/api/get?key=/works/${id}`)) as {
			status?: string;
			result?: unknown;
		};
		if (res?.status !== 'ok') throw new NotFound(id);
		return res.result;
	}
}

export default async function handler(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const origin = url.origin;
	const id = url.searchParams.get('id');

	// /b?q=…: search, results link to their public pages.
	if (id === null) {
		const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
		if (!q) return html(renderSearchPage('', [], origin), 200, CACHE_OK);
		try {
			const params = new URLSearchParams({ q, fields: SEARCH_FIELDS, limit: '12' });
			const hits = parseSearch(await getJson(`/search.json?${params}`));
			return html(renderSearchPage(q, hits, origin), 200, 'public, max-age=60, s-maxage=3600');
		} catch (e) {
			console.error('public book search: Open Library failed', String(e));
			return html(renderErrorPage(origin, "Couldn't search right now"), 503, CACHE_ERROR);
		}
	}

	// Validate before any fetch.
	if (!isWorkId(id)) return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);

	// The search index gives the title, authors, year and cover. The full work
	// record adds the description, but Open Library refuses it to some hosting
	// networks, so the page also works without it.
	const params = new URLSearchParams({ q: `key:/works/${id}`, fields: SEARCH_FIELDS, limit: '1' });
	const [hit, record] = await Promise.all([
		getJson(`/search.json?${params}`)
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

	if (work?.redirectTo) {
		return new Response(null, {
			status: 301,
			headers: { Location: `/b/${work.redirectTo}`, 'Cache-Control': CACHE_OK }
		});
	}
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
						getJson(`${key}.json`)
							.then(parseAuthor)
							.catch(() => null)
					)
				);
	const book = toPublicBook(id, work, authors, found);
	if (!book) return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
	return html(renderBookPage(book, origin), 200, work ? CACHE_OK : CACHE_PARTIAL);
}
