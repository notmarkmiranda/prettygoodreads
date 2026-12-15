/**
 * Public book pages: GET /b/<work ID> (and /b?q=<search>), rewritten here by
 * vercel.json. Fetches the work from Open Library and returns full HTML with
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
const CACHE_NOT_FOUND = 'public, max-age=60, s-maxage=600';
const CACHE_ERROR = 'public, max-age=0, s-maxage=60';

const SECURITY = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	// No scripts at all; images only from Open Library's covers; forms post here.
	'Content-Security-Policy':
		"default-src 'none'; img-src https://covers.openlibrary.org; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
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
	if (!res.ok) {
		const hint = `${res.headers.get('server') ?? ''} ${(await res.text().catch(() => '')).slice(0, 160)}`;
		throw new Error(
			`Open Library ${res.status} for ${path.split('?')[0]}: ${hint.replace(/\s+/g, ' ')}`
		);
	}
	return res.json();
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
			const params = new URLSearchParams({
				q,
				fields: 'key,title,author_name,first_publish_year,cover_i',
				limit: '12'
			});
			const hits = parseSearch(await getJson(`/search.json?${params}`));
			return html(renderSearchPage(q, hits, origin), 200, 'public, max-age=60, s-maxage=3600');
		} catch (e) {
			console.error('public book search: Open Library failed', String(e));
			return html(renderErrorPage(origin, "Couldn't search right now"), 503, CACHE_ERROR);
		}
	}

	// Validate before any fetch.
	if (!isWorkId(id)) return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);

	try {
		const searchParams = new URLSearchParams({
			q: `key:/works/${id}`,
			fields: 'key,title,author_name,first_publish_year,cover_i',
			limit: '1'
		});
		const [workJson, hit] = await Promise.all([
			getJson(`/works/${id}.json`),
			// The search index has the first-published year; a failure here isn't fatal.
			getJson(`/search.json?${searchParams}`)
				.then((j) => parseSearch(j)[0] ?? null)
				.catch((e): SearchHit | null => {
					console.error('public book page: search fallback failed', String(e));
					return null;
				})
		]);
		const work = parseWork(workJson);
		if (!work) return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
		if (work.redirectTo) {
			return new Response(null, {
				status: 301,
				headers: { Location: `/b/${work.redirectTo}`, 'Cache-Control': CACHE_OK }
			});
		}
		const authors = await Promise.all(
			work.authorKeys.slice(0, 3).map((key) =>
				getJson(`${key}.json`)
					.then(parseAuthor)
					.catch(() => null)
			)
		);
		const book = toPublicBook(id, work, authors, hit?.id === id ? hit : null);
		return html(renderBookPage(book, origin), 200, CACHE_OK);
	} catch (e) {
		if (e instanceof NotFound) {
			return html(renderErrorPage(origin, 'Book not found'), 404, CACHE_NOT_FOUND);
		}
		console.error('public book page: Open Library failed', id, String(e));
		return html(renderErrorPage(origin, "Couldn't load this book"), 503, CACHE_ERROR);
	}
}
