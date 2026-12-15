import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/b.ts';

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stubOpenLibrary(routes: Record<string, () => Response | Promise<Response>>) {
	const calls: string[] = [];
	vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push(url);
		expect((init?.headers as Record<string, string>)['User-Agent']).toMatch(/^GoodPages\//);
		const route = Object.keys(routes).find((p) => url.includes(p));
		if (!route) return new Response('missing', { status: 404 });
		return routes[route]();
	});
	return calls;
}

const get = (path: string) => handler(new Request(`https://prettygoodreads.vercel.app${path}`));

afterEach(() => vi.unstubAllGlobals());

describe('/b handler', () => {
	it('404s an invalid ID without fetching anything', async () => {
		const calls = stubOpenLibrary({});
		for (const id of ['not-an-id', 'OL1M', '../works/OL1W', 'OL1W%3Cscript%3E']) {
			const res = await get(`/api/b?id=${id}`);
			expect(res.status).toBe(404);
			expect(res.headers.get('Cache-Control')).toBe('public, max-age=60, s-maxage=600');
		}
		expect(calls).toEqual([]);
	});

	it('renders a work with Open Graph tags and a long CDN cache', async () => {
		stubOpenLibrary({
			'/works/OL45804W.json': () =>
				json({
					title: 'Fantastic Mr Fox',
					description: 'A clever fox.',
					covers: [6498519],
					authors: [{ author: { key: '/authors/OL34184A' } }]
				}),
			'/authors/OL34184A.json': () => json({ name: 'Roald Dahl' }),
			'/search.json': () =>
				json({
					docs: [{ key: '/works/OL45804W', title: 'Fantastic Mr Fox', first_publish_year: 1970 }]
				})
		});
		const res = await get('/api/b?id=OL45804W');
		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
		// Covers redirect to the Internet Archive; the policy must allow it.
		expect(res.headers.get('Content-Security-Policy')).toContain('https://*.archive.org');
		expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
		expect(res.headers.get('Cache-Control')).toContain('s-maxage=86400');
		expect(res.headers.get('Cache-Control')).toContain('stale-while-revalidate');
		const html = await res.text();
		expect(html).toContain('<meta property="og:title" content="Fantastic Mr Fox by Roald Dahl">');
		expect(html).toContain(
			'<meta property="og:url" content="https://prettygoodreads.vercel.app/b/OL45804W">'
		);
		expect(html).toContain('https://covers.openlibrary.org/b/id/6498519-L.jpg');
		expect(html).toContain('First published 1970');
	});

	it('shows "couldn\'t load" with a short cache when Open Library is down', async () => {
		stubOpenLibrary({
			'/works/': () => new Response('oops', { status: 502 }),
			'/search.json': () => new Response('oops', { status: 502 })
		});
		const res = await get('/api/b?id=OL45804W');
		expect(res.status).toBe(503);
		expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60');
		expect(await res.text()).toContain('Couldn&#39;t load this book');
	});

	it('404s a work Open Library does not have', async () => {
		stubOpenLibrary({ '/search.json': () => json({ docs: [] }) });
		expect((await get('/api/b?id=OL999999999W')).status).toBe(404);
	});

	it('still renders from the search index when the work record is refused', async () => {
		stubOpenLibrary({
			'/works/': () => new Response('<h1>403 Forbidden</h1>', { status: 403 }),
			'/search.json': () =>
				json({
					docs: [
						{
							key: '/works/OL45804W',
							title: 'Fantastic Mr Fox',
							author_name: ['Roald Dahl'],
							first_publish_year: 1970,
							cover_i: 6498519
						}
					]
				})
		});
		const res = await get('/api/b?id=OL45804W');
		expect(res.status).toBe(200);
		expect(res.headers.get('Cache-Control')).toContain('s-maxage=3600');
		const html = await res.text();
		expect(html).toContain('<meta property="og:title" content="Fantastic Mr Fox by Roald Dahl">');
		expect(html).toContain('By Roald Dahl. First published 1970');
		expect(html).not.toContain('class="desc"');
	});

	it('redirects a merged work to its new ID', async () => {
		stubOpenLibrary({
			'/works/OL1W.json': () => json({ type: { key: '/type/redirect' }, location: '/works/OL2W' })
		});
		const res = await get('/api/b?id=OL1W');
		expect(res.status).toBe(301);
		expect(res.headers.get('Location')).toBe('/b/OL2W');
	});

	it('searches with /b?q=', async () => {
		stubOpenLibrary({
			'/search.json': () => json({ docs: [{ key: '/works/OL45804W', title: 'Fantastic Mr Fox' }] })
		});
		const html = await (await get('/api/b?q=fox')).text();
		expect(html).toContain('href="/b/OL45804W"');
	});
});
