import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/b.ts';

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const HIT = {
	key: '/works/OL45804W',
	title: 'Fantastic Mr Fox',
	author_name: ['Roald Dahl'],
	first_publish_year: 1970,
	cover_i: 6498519,
	isbn: ['9780142410349']
};
const VOLUME = {
	id: 'zyTCAlFPjgYC',
	volumeInfo: {
		title: 'Fantastic Mr Fox',
		authors: ['Roald Dahl'],
		publishedDate: '2007',
		description: '<p>Boggis, Bunce and Bean are three nasty farmers.</p>',
		industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780142410349' }],
		imageLinks: { thumbnail: 'http://books.google.com/books/content?id=zyTCAlFPjgYC&zoom=1' }
	}
};

/** Stub Open Library and Google: the first route whose key appears in the URL answers. */
function stub(routes: Record<string, () => Response | Promise<Response>>) {
	const calls: string[] = [];
	vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push(url);
		const headers = init?.headers as Record<string, string>;
		if (url.includes('openlibrary.org')) expect(headers['User-Agent']).toMatch(/^GoodPages\//);
		if (url.includes('googleapis.com')) {
			expect(url).toContain('key=test-key');
			expect(url).toContain('country=US');
			expect(headers.Referer).toBe('https://prettygoodreads.vercel.app/');
		}
		const route = Object.keys(routes).find((p) => url.includes(p));
		if (!route) return new Response('missing', { status: 404 });
		return routes[route]();
	});
	return calls;
}

const get = (path: string) => handler(new Request(`https://prettygoodreads.vercel.app${path}`));

beforeEach(() => vi.stubEnv('PUBLIC_GOOGLE_BOOKS_KEY', 'test-key'));
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('/b handler', () => {
	it('404s an invalid ID without fetching anything', async () => {
		const calls = stub({});
		for (const id of [
			'not-an-id',
			'OL1M',
			'ol-OL1M',
			'g-short',
			'../works/OL1W',
			'ol-OL1W%3Cscript%3E'
		]) {
			const res = await get(`/api/b?id=${id}`);
			expect(res.status).toBe(404);
			expect(res.headers.get('Cache-Control')).toBe('public, max-age=60, s-maxage=600');
		}
		expect(calls).toEqual([]);
	});

	it('redirects an old /b/OL…W link to /b/ol-OL…W without fetching', async () => {
		const calls = stub({});
		const res = await get('/api/b?id=OL45804W');
		expect(res.status).toBe(301);
		expect(res.headers.get('Location')).toBe('/b/ol-OL45804W');
		expect(calls).toEqual([]);
	});

	it('renders a work with its own description, without asking Google', async () => {
		const calls = stub({
			'/works/OL45804W.json': () =>
				json({
					title: 'Fantastic Mr Fox',
					description: 'A clever fox.',
					covers: [6498519],
					authors: [{ author: { key: '/authors/OL34184A' } }]
				}),
			'/search.json': () => json({ docs: [HIT] })
		});
		const res = await get('/api/b?id=ol-OL45804W');
		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		expect(csp).toContain("default-src 'none'");
		expect(csp).toContain('https://*.archive.org'); // Open Library covers redirect there
		expect(csp).toContain('https://books.google.com');
		expect(res.headers.get('Cache-Control')).toContain('s-maxage=86400');
		expect(res.headers.get('Cache-Control')).toContain('stale-while-revalidate');
		const html = await res.text();
		expect(html).toContain('<meta property="og:title" content="Fantastic Mr Fox by Roald Dahl">');
		expect(html).toContain(
			'<meta property="og:url" content="https://prettygoodreads.vercel.app/b/ol-OL45804W">'
		);
		expect(html).toContain('A clever fox.');
		expect(html).toContain('First published 1970');
		expect(calls.some((u) => u.includes('googleapis.com'))).toBe(false);
	});

	it('gets the description from Google by ISBN when the work record is refused', async () => {
		const calls = stub({
			'/works/': () => new Response('<h1>403 Forbidden</h1>', { status: 403 }),
			'/api/get': () => new Response('<h1>403 Forbidden</h1>', { status: 403 }),
			'/search.json': () => json({ docs: [HIT] }),
			'googleapis.com/books/v1/volumes?': () => json({ items: [VOLUME] })
		});
		const res = await get('/api/b?id=ol-OL45804W');
		expect(res.status).toBe(200);
		expect(res.headers.get('Cache-Control')).toContain('s-maxage=86400');
		const html = await res.text();
		expect(html).toContain('<p class="desc">Boggis, Bunce and Bean are three nasty farmers.</p>');
		expect(html).toContain('content="Boggis, Bunce and Bean are three nasty farmers."');
		expect(html).toContain('Book details from Open Library and Google Books.');
		expect(calls.find((u) => u.includes('googleapis.com'))).toContain('q=isbn%3A9780142410349');
	});

	it('shows the basics when Google is out of quota, cached for an hour', async () => {
		stub({
			'/works/': () => new Response('Forbidden', { status: 403 }),
			'/search.json': () => json({ docs: [HIT] }),
			'googleapis.com': () => json({ error: { code: 429, message: 'Quota exceeded' } }, 429)
		});
		const res = await get('/api/b?id=ol-OL45804W');
		expect(res.status).toBe(200);
		expect(res.headers.get('Cache-Control')).toContain('s-maxage=3600');
		const html = await res.text();
		expect(html).toContain('By Roald Dahl. First published 1970');
		expect(html).not.toContain('class="desc"');
	});

	it('ignores a Google result that is a different book', async () => {
		stub({
			'/works/': () => new Response('Forbidden', { status: 403 }),
			'/search.json': () => json({ docs: [{ ...HIT, isbn: [] }] }),
			'googleapis.com': () =>
				json({
					items: [
						{
							id: 'otherVolume1',
							volumeInfo: {
								title: 'Charlie and the Chocolate Factory',
								authors: ['Roald Dahl'],
								description: 'Wonka.'
							}
						}
					]
				})
		});
		const html = await (await get('/api/b?id=ol-OL45804W')).text();
		expect(html).not.toContain('Wonka');
	});

	it('renders a Google volume page', async () => {
		stub({ 'googleapis.com/books/v1/volumes/zyTCAlFPjgYC': () => json(VOLUME) });
		const res = await get('/api/b?id=g-zyTCAlFPjgYC');
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain(
			'<meta property="og:url" content="https://prettygoodreads.vercel.app/b/g-zyTCAlFPjgYC">'
		);
		expect(html).toContain('Published 2007');
		expect(html).toContain('Open in Google Books →');
		expect(html).toContain('https://books.google.com/books/content?id=zyTCAlFPjgYC&amp;zoom=1');
	});

	it('404s a missing Google volume and 503s (briefly) when Google is out of quota', async () => {
		stub({});
		expect((await get('/api/b?id=g-zyTCAlFPjgYC')).status).toBe(404);
		stub({ 'googleapis.com': () => json({ error: { code: 429 } }, 429) });
		const res = await get('/api/b?id=g-zyTCAlFPjgYC');
		expect(res.status).toBe(503);
		expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60');
	});

	it('shows "couldn\'t load" with a short cache when Open Library is down', async () => {
		stub({
			'/works/': () => new Response('oops', { status: 502 }),
			'/api/get': () => new Response('oops', { status: 502 }),
			'/search.json': () => new Response('oops', { status: 502 })
		});
		const res = await get('/api/b?id=ol-OL45804W');
		expect(res.status).toBe(503);
		expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60');
		expect(await res.text()).toContain('Couldn&#39;t load this book');
	});

	it('404s a work Open Library does not have', async () => {
		stub({ '/search.json': () => json({ docs: [] }) });
		expect((await get('/api/b?id=ol-OL999999999W')).status).toBe(404);
	});

	it('redirects a merged work to its new ID', async () => {
		stub({
			'/works/OL1W.json': () => json({ type: { key: '/type/redirect' }, location: '/works/OL2W' })
		});
		const res = await get('/api/b?id=ol-OL1W');
		expect(res.status).toBe(301);
		expect(res.headers.get('Location')).toBe('/b/ol-OL2W');
	});

	it('searches with /b?q=, linking results to /b/ol-…', async () => {
		stub({ '/search.json': () => json({ docs: [HIT] }) });
		const html = await (await get('/api/b?q=fox')).text();
		expect(html).toContain('href="/b/ol-OL45804W"');
	});
});
