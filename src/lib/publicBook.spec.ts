import { describe, expect, it } from 'vitest';
import {
	bookShareUrl,
	buildMeta,
	cleanDescription,
	escapeHtml,
	isWorkId,
	metaHtml,
	parseAuthor,
	parseSearch,
	parseWork,
	renderBookPage,
	renderErrorPage,
	renderSearchPage,
	toPublicBook,
	truncate,
	workIdFromKey,
	type PublicBook
} from './publicBook';

const ORIGIN = 'https://prettygoodreads.vercel.app';

// Shapes of real Open Library responses (trimmed).
const WORK = {
	key: '/works/OL45804W',
	type: { key: '/type/work' },
	title: 'Fantastic Mr Fox',
	description: {
		type: '/type/text',
		value:
			'The main character of [Fantastic Mr. Fox](https://en.wikipedia.org/wiki/Fantastic_Mr_Fox) is an extremely clever anthropomorphized fox.\r\n\r\n----------\r\nAlso contained in:\r\n\r\n - [The Roald Dahl Treasury][1]\r\n\r\n  [1]: https://openlibrary.org/works/OL1W'
	},
	covers: [-1, 6498519, 8904777],
	authors: [{ author: { key: '/authors/OL34184A' }, type: { key: '/type/author_role' } }],
	first_publish_date: 'October 1, 1974'
};
const AUTHOR = { key: '/authors/OL34184A', name: 'Roald Dahl' };
const SEARCH = {
	docs: [
		{
			key: '/works/OL45804W',
			title: 'Fantastic Mr Fox',
			author_name: ['Roald Dahl'],
			first_publish_year: 1970,
			cover_i: 6498519
		},
		{ key: '/books/OL1M', title: 'An edition, not a work' },
		{ key: '/works/OL2W', title: 'Danny the Champion of the World' }
	]
};

describe('work IDs', () => {
	it('accepts only OL…W', () => {
		expect(isWorkId('OL45804W')).toBe(true);
		for (const bad of [
			'ol45804w',
			'OL45804M',
			'OL45804A',
			'OLW',
			'45804',
			'OL45804W/x',
			' OL1W',
			'',
			null,
			42
		]) {
			expect(isWorkId(bad)).toBe(false);
		}
	});

	it('reads a work key and builds the share link', () => {
		expect(workIdFromKey('/works/OL45804W')).toBe('OL45804W');
		expect(workIdFromKey('google:abc')).toBeNull();
		expect(bookShareUrl('OL45804W', ORIGIN)).toBe(`${ORIGIN}/b/OL45804W`);
		expect(bookShareUrl('OL45804W', `${ORIGIN}/`)).toBe(`${ORIGIN}/b/OL45804W`);
		expect(bookShareUrl('../admin', ORIGIN)).toBeNull();
	});
});

describe('parseWork', () => {
	it('reads a work with a {value} description, skipping -1 covers', () => {
		expect(parseWork(WORK)).toEqual({
			title: 'Fantastic Mr Fox',
			description:
				'The main character of Fantastic Mr. Fox is an extremely clever anthropomorphized fox.',
			coverId: 6498519,
			authorKeys: ['/authors/OL34184A'],
			firstPublishYear: 1974,
			redirectTo: null
		});
	});

	it('reads a plain-string description and missing fields', () => {
		const w = parseWork({ title: 'X', description: 'Short and plain.' });
		expect(w).toMatchObject({ description: 'Short and plain.', coverId: null, authorKeys: [] });
		expect(w?.firstPublishYear).toBeNull();
	});

	it('follows a merged work', () => {
		expect(
			parseWork({ type: { key: '/type/redirect' }, location: '/works/OL99W' })?.redirectTo
		).toBe('OL99W');
	});

	it('rejects junk', () => {
		expect(parseWork(null)).toBeNull();
		expect(parseWork({ title: '' })).toBeNull();
		expect(parseWork('nope')).toBeNull();
	});

	it('reads authors and search results', () => {
		expect(parseAuthor(AUTHOR)).toBe('Roald Dahl');
		expect(parseAuthor({})).toBeNull();
		expect(parseSearch(SEARCH).map((h) => h.id)).toEqual(['OL45804W', 'OL2W']);
		expect(parseSearch(SEARCH)[0]).toMatchObject({ year: 1970, authors: ['Roald Dahl'] });
		expect(parseSearch({})).toEqual([]);
	});
});

describe('descriptions', () => {
	it('keeps readable text from markdown and drops HTML, including script contents', () => {
		expect(
			cleanDescription(
				'A <b>bold</b> tale.<script>alert("x")</script> See [the site][1].\n[1]: http://x'
			)
		).toBe('A bold tale. See the site.');
	});

	it('truncates at a word boundary', () => {
		expect(truncate('one two three four five', 14)).toBe('one two three…');
		expect(truncate('short', 14)).toBe('short');
	});
});

describe('escaping', () => {
	it('escapes the HTML specials', () => {
		expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
			'&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;'
		);
	});

	it('never lets a <script> in Open Library text into the page or the meta tags', () => {
		const evil: PublicBook = {
			id: 'OL1W',
			title: '"><script>alert(1)</script>',
			authors: ['<img src=x onerror=alert(2)>'],
			year: 2000,
			// What reaches the page after cleanDescription can still hold angle brackets
			// (e.g. "&lt;script&gt;" written as text); it must come out escaped.
			description: '<script>alert(3)</script> & more',
			coverId: 1
		};
		const html = renderBookPage(evil, ORIGIN);
		expect(html).not.toMatch(/<script/i);
		expect(html).not.toMatch(/<img src=x/i);
		expect(html).toContain('&lt;script&gt;alert(3)&lt;/script&gt; &amp; more');
		expect(html).toContain('content="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
	});
});

describe('meta tags and pages', () => {
	const book = toPublicBook('OL45804W', parseWork(WORK)!, ['Roald Dahl'], parseSearch(SEARCH)[0])!;

	it('combines the work, authors and search fallback', () => {
		expect(book).toMatchObject({ authors: ['Roald Dahl'], year: 1970, coverId: 6498519 });
		const noAuthors = toPublicBook('OL45804W', parseWork(WORK)!, [null], parseSearch(SEARCH)[0])!;
		expect(noAuthors.authors).toEqual(['Roald Dahl']);
	});

	it('builds the page from the search index alone when the work record is unavailable', () => {
		const hit = parseSearch({
			docs: [{ ...SEARCH.docs[0], first_sentence: ['Down in the valley there were three farms.'] }]
		})[0];
		expect(toPublicBook('OL45804W', null, [], hit)).toEqual({
			id: 'OL45804W',
			title: 'Fantastic Mr Fox',
			authors: ['Roald Dahl'],
			year: 1970,
			description: 'Down in the valley there were three farms.',
			coverId: 6498519
		});
		expect(toPublicBook('OL45804W', null, [], null)).toBeNull();
	});

	it('builds Open Graph and Twitter tags with the large cover', () => {
		const tags = Object.fromEntries(
			buildMeta(book, `${ORIGIN}/b/OL45804W`).map((t) => [t.key, t.content])
		);
		expect(tags).toMatchObject({
			'og:title': 'Fantastic Mr Fox by Roald Dahl',
			'og:url': `${ORIGIN}/b/OL45804W`,
			'og:image': 'https://covers.openlibrary.org/b/id/6498519-L.jpg',
			'twitter:card': 'summary_large_image',
			'twitter:image': 'https://covers.openlibrary.org/b/id/6498519-L.jpg'
		});
		expect(tags['og:description']).toMatch(/^The main character of Fantastic Mr\. Fox/);
	});

	it('falls back to a byline when there is no description, and drops the image without a cover', () => {
		const bare = { ...book, description: '', coverId: null };
		const tags = Object.fromEntries(
			buildMeta(bare, `${ORIGIN}/b/OL45804W`).map((t) => [t.key, t.content])
		);
		expect(tags['og:description']).toBe('By Roald Dahl. First published 1970');
		expect(tags['og:image']).toBeUndefined();
		expect(tags['twitter:card']).toBe('summary');
	});

	it('writes the tags into the page head', () => {
		const html = renderBookPage(book, ORIGIN);
		expect(html).toContain('<meta property="og:title" content="Fantastic Mr Fox by Roald Dahl">');
		expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/b/OL45804W">`);
		expect(html).toContain('href="https://openlibrary.org/works/OL45804W"');
		expect(html).toContain('First published 1970');
		expect(metaHtml([{ attr: 'name', key: 'x', content: 'a"b' }])).toBe(
			'<meta name="x" content="a&quot;b">'
		);
	});

	it('error and search pages carry the search box', () => {
		expect(renderErrorPage(ORIGIN, "Couldn't load this book")).toContain('name="q"');
		const results = renderSearchPage('<fox>', parseSearch(SEARCH), ORIGIN);
		expect(results).toContain('href="/b/OL45804W"');
		expect(results).toContain('value="&lt;fox&gt;"');
		expect(results).not.toContain('<fox>');
	});
});

describe('the public route stores nothing', () => {
	it('imports no Supabase client and reads no env', async () => {
		const { readFileSync } = await import('node:fs');
		for (const f of ['api/b.ts', 'src/lib/publicBook.ts']) {
			const src = readFileSync(f, 'utf8');
			expect(src).not.toMatch(/from\s+['"][^'"]*(supabase|\$env|data\.ts|settings|auth)/i);
			expect(src).not.toMatch(/process\.env|import\.meta\.env/);
		}
	});
});
