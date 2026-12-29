import { describe, expect, it } from 'vitest';
import {
	bookShareUrl,
	buildMeta,
	cleanDescription,
	escapeHtml,
	googleQueryFor,
	googleToPublicBook,
	isWorkId,
	metaHtml,
	parseAuthor,
	parseBookSlug,
	parseGoogleSearch,
	parseGoogleVolume,
	parseSearch,
	parseWork,
	pickGoogleMatch,
	refFromExternalId,
	shareRefFor,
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
// Shape of a real Google Books volume (trimmed).
const VOLUME = {
	id: 'zyTCAlFPjgYC',
	volumeInfo: {
		title: 'Fantastic Mr Fox',
		authors: ['Roald Dahl'],
		publishedDate: '2007-08-16',
		description:
			'<p>Boggis, Bunce and Bean are <b>three of the nastiest</b> farmers&nbsp;you could meet.</p><br><p>Mr Fox &amp; family hide.</p>',
		industryIdentifiers: [
			{ type: 'ISBN_10', identifier: '0142410349' },
			{ type: 'ISBN_13', identifier: '9780142410349' }
		],
		imageLinks: {
			smallThumbnail: 'http://books.google.com/books/content?id=zyTCAlFPjgYC&zoom=5&edge=curl',
			thumbnail: 'http://books.google.com/books/content?id=zyTCAlFPjgYC&zoom=1&edge=curl'
		}
	}
};
const SEARCH = {
	docs: [
		{
			key: '/works/OL45804W',
			title: 'Fantastic Mr Fox',
			author_name: ['Roald Dahl'],
			first_publish_year: 1970,
			cover_i: 6498519,
			isbn: ['0140328726', '9780140328721', 'junk', '9780375822063']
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

	it('reads a search result and builds the share link for either source', () => {
		expect(workIdFromKey('/works/OL45804W')).toBe('OL45804W');
		expect(refFromExternalId('/works/OL45804W')).toEqual({ source: 'ol', id: 'OL45804W' });
		expect(refFromExternalId('google:zyTCAlFPjgYC')).toEqual({
			source: 'google',
			id: 'zyTCAlFPjgYC'
		});
		expect(refFromExternalId('google:short')).toBeNull();
		expect(refFromExternalId(null)).toBeNull();
		expect(bookShareUrl({ source: 'ol', id: 'OL45804W' }, ORIGIN)).toBe(`${ORIGIN}/b/ol-OL45804W`);
		expect(bookShareUrl({ source: 'google', id: 'zyTCAlFPjgYC' }, `${ORIGIN}/`)).toBe(
			`${ORIGIN}/b/g-zyTCAlFPjgYC`
		);
		expect(bookShareUrl({ source: 'ol', id: '../admin' }, ORIGIN)).toBeNull();
		expect(bookShareUrl({ source: 'google', id: 'a/b' }, ORIGIN)).toBeNull();
	});

	it('shares the Google volume first, else the Open Library work', () => {
		expect(shareRefFor({ externalId: '/works/OL45804W', googleId: 'zyTCAlFPjgYC' })).toEqual({
			source: 'google',
			id: 'zyTCAlFPjgYC'
		});
		expect(shareRefFor({ externalId: '/works/OL45804W' })).toEqual({
			source: 'ol',
			id: 'OL45804W'
		});
		expect(shareRefFor({ externalId: '/works/OL45804W', googleId: 'bad id' })).toEqual({
			source: 'ol',
			id: 'OL45804W'
		});
		expect(shareRefFor({ externalId: 'google:zyTCAlFPjgYC' })).toEqual({
			source: 'google',
			id: 'zyTCAlFPjgYC'
		});
	});

	it('parses /b/ slugs, splitting on the first dash only', () => {
		expect(parseBookSlug('ol-OL45804W')).toEqual({
			ref: { source: 'ol', id: 'OL45804W' },
			legacy: false
		});
		expect(parseBookSlug('g-zyTCAlFPjgYC')).toEqual({
			ref: { source: 'google', id: 'zyTCAlFPjgYC' },
			legacy: false
		});
		// Google IDs can contain "-" and "_".
		expect(parseBookSlug('g-ab-d_fghijkl')?.ref).toEqual({ source: 'google', id: 'ab-d_fghijkl' });
		// Old links redirect.
		expect(parseBookSlug('OL45804W')).toEqual({
			ref: { source: 'ol', id: 'OL45804W' },
			legacy: true
		});
		for (const bad of [
			'not-an-id',
			'ol-45804',
			'ol-OL45804M',
			'g-short',
			'g-zyTCAlFPjgYC1',
			'x-zyTCAlFPjgYC',
			'g-zyTCAlF<jgYC',
			'',
			null
		]) {
			expect(parseBookSlug(bad)).toBeNull();
		}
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
		expect(parseSearch(SEARCH)[0]).toMatchObject({
			year: 1970,
			authors: ['Roald Dahl'],
			isbns: ['9780140328721', '9780375822063']
		});
		expect(parseSearch({})).toEqual([]);
	});
});

describe('Google Books', () => {
	it('reads a volume: HTML description cleaned, https cover without the curl', () => {
		expect(parseGoogleVolume(VOLUME)).toEqual({
			id: 'zyTCAlFPjgYC',
			title: 'Fantastic Mr Fox',
			authors: ['Roald Dahl'],
			year: 2007,
			description:
				'Boggis, Bunce and Bean are three of the nastiest farmers you could meet. Mr Fox & family hide.',
			cover: 'https://books.google.com/books/content?id=zyTCAlFPjgYC&zoom=1',
			isbns: ['9780142410349'],
			categories: []
		});
		expect(parseGoogleVolume({ id: 'bad', volumeInfo: { title: 'x' } })).toBeNull();
		expect(parseGoogleSearch({ items: [VOLUME, {}] })).toHaveLength(1);
		expect(parseGoogleSearch({})).toEqual([]);
	});

	it('drops a script hidden in a Google description, even entity-encoded', () => {
		const v = parseGoogleVolume({
			...VOLUME,
			volumeInfo: {
				...VOLUME.volumeInfo,
				description: 'Hi<script>x()</script> &lt;script&gt;y()&lt;/script&gt; there'
			}
		});
		expect(v?.description).toBe('Hi there');
	});

	it('matches by ISBN, else by title and author; never guesses', () => {
		const book = { title: 'Fantastic Mr Fox', authors: ['Roald Dahl'], isbns: ['9780142410349'] };
		const vol = parseGoogleVolume(VOLUME)!;
		const other = {
			...vol,
			id: 'otherVolume1',
			title: 'Charlie and the Chocolate Factory',
			isbns: []
		};
		expect(pickGoogleMatch([other, vol], book)?.id).toBe('zyTCAlFPjgYC');
		expect(pickGoogleMatch([{ ...vol, isbns: [] }], { ...book, isbns: [] })?.id).toBe(
			'zyTCAlFPjgYC'
		);
		// Same title, different author: no match.
		expect(
			pickGoogleMatch([{ ...vol, isbns: [], authors: ['Someone Else'] }], { ...book, isbns: [] })
		).toBeNull();
		expect(pickGoogleMatch([other], book)).toBeNull();
	});

	it('queries by ISBN when it can', () => {
		expect(googleQueryFor({ title: 'X', authors: ['A'], isbns: ['9780142410349'] })).toBe(
			'isbn:9780142410349'
		);
		expect(
			googleQueryFor({
				title: 'Bird by Bird: Some "Instructions"',
				authors: ['Anne Lamott'],
				isbns: []
			})
		).toBe('intitle:"Bird by Bird" inauthor:"Anne Lamott"');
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
			ref: { source: 'ol', id: 'OL1W' },
			title: '"><script>alert(1)</script>',
			authors: ['<img src=x onerror=alert(2)>'],
			year: 2000,
			yearLabel: 'First published',
			// Whatever reaches the page must come out escaped.
			description: '<script>alert(3)</script> & more',
			cover: 'https://covers.openlibrary.org/b/id/1-L.jpg?"onerror="x',
			sourceName: 'Open Library',
			sourceUrl: 'https://openlibrary.org/works/OL1W',
			credit: 'Book details from Open Library.'
		};
		const html = renderBookPage(evil, ORIGIN);
		expect(html).not.toMatch(/<script/i);
		expect(html).not.toMatch(/<img src=x/i);
		expect(html).toContain('&lt;script&gt;alert(3)&lt;/script&gt; &amp; more');
		expect(html).toContain('content="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(html).not.toContain('"onerror="');
	});
});

describe('meta tags and pages', () => {
	const book = toPublicBook('OL45804W', parseWork(WORK)!, ['Roald Dahl'], parseSearch(SEARCH)[0])!;

	it('combines the work, authors and search fallback', () => {
		expect(book).toMatchObject({
			authors: ['Roald Dahl'],
			year: 1970,
			cover: 'https://covers.openlibrary.org/b/id/6498519-L.jpg'
		});
		const noAuthors = toPublicBook('OL45804W', parseWork(WORK)!, [null], parseSearch(SEARCH)[0])!;
		expect(noAuthors.authors).toEqual(['Roald Dahl']);
	});

	it('builds the page from the search index alone when the work record is unavailable', () => {
		const hit = parseSearch(SEARCH)[0];
		expect(toPublicBook('OL45804W', null, [], hit)).toMatchObject({
			ref: { source: 'ol', id: 'OL45804W' },
			title: 'Fantastic Mr Fox',
			authors: ['Roald Dahl'],
			year: 1970,
			description: '',
			cover: 'https://covers.openlibrary.org/b/id/6498519-L.jpg',
			credit: 'Book details from Open Library.'
		});
		expect(toPublicBook('OL45804W', null, [], null)).toBeNull();
	});

	it('takes the description from the matching Google volume when the record has none', () => {
		const withGoogle = toPublicBook(
			'OL45804W',
			null,
			[],
			parseSearch(SEARCH)[0],
			parseGoogleVolume(VOLUME)
		);
		expect(withGoogle?.description).toMatch(/^Boggis, Bunce and Bean/);
		expect(withGoogle?.cover).toBe('https://covers.openlibrary.org/b/id/6498519-L.jpg'); // Open Library's cover still wins
		expect(withGoogle?.credit).toBe('Book details from Open Library and Google Books.');
		// The record's own description wins over Google's.
		expect(
			toPublicBook('OL45804W', parseWork(WORK), [], null, parseGoogleVolume(VOLUME))?.description
		).toMatch(/^The main character/);
	});

	it('builds a Google volume page: edition year, Google link and cover', () => {
		const g = googleToPublicBook(parseGoogleVolume(VOLUME)!);
		const html = renderBookPage(g, ORIGIN);
		expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/b/g-zyTCAlFPjgYC">`);
		expect(html).toContain('Published 2007');
		expect(html).toContain('href="https://books.google.com/books?id=zyTCAlFPjgYC"');
		expect(html).toContain('Open in Google Books →');
		expect(html).toContain(
			'<meta property="og:image" content="https://books.google.com/books/content?id=zyTCAlFPjgYC&amp;zoom=1">'
		);
	});

	it('builds Open Graph and Twitter tags with the large cover', () => {
		const tags = Object.fromEntries(
			buildMeta(book, `${ORIGIN}/b/ol-OL45804W`).map((t) => [t.key, t.content])
		);
		expect(tags).toMatchObject({
			'og:title': 'Fantastic Mr Fox by Roald Dahl',
			'og:url': `${ORIGIN}/b/ol-OL45804W`,
			'og:image': 'https://covers.openlibrary.org/b/id/6498519-L.jpg',
			'twitter:card': 'summary_large_image',
			'twitter:image': 'https://covers.openlibrary.org/b/id/6498519-L.jpg'
		});
		expect(tags['og:description']).toMatch(/^The main character of Fantastic Mr\. Fox/);
	});

	it('falls back to a byline when there is no description, and drops the image without a cover', () => {
		const bare = { ...book, description: '', cover: null };
		const tags = Object.fromEntries(
			buildMeta(bare, `${ORIGIN}/b/ol-OL45804W`).map((t) => [t.key, t.content])
		);
		expect(tags['og:description']).toBe('By Roald Dahl. First published 1970');
		expect(tags['og:image']).toBeUndefined();
		expect(tags['twitter:card']).toBe('summary');
	});

	it('writes the tags into the page head', () => {
		const html = renderBookPage(book, ORIGIN);
		expect(html).toContain('<meta property="og:title" content="Fantastic Mr Fox by Roald Dahl">');
		expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/b/ol-OL45804W">`);
		expect(html).toContain('href="https://openlibrary.org/works/OL45804W"');
		expect(html).toContain('First published 1970');
		expect(metaHtml([{ attr: 'name', key: 'x', content: 'a"b' }])).toBe(
			'<meta name="x" content="a&quot;b">'
		);
	});

	it('error and search pages carry the search box', () => {
		expect(renderErrorPage(ORIGIN, "Couldn't load this book")).toContain('name="q"');
		const results = renderSearchPage('<fox>', parseSearch(SEARCH), ORIGIN);
		expect(results).toContain('href="/b/ol-OL45804W"');
		expect(results).toContain('value="&lt;fox&gt;"');
		expect(results).not.toContain('<fox>');
	});
});

describe('the public route stores nothing', () => {
	it('imports no Supabase client and reads only the public Google Books key', async () => {
		const { readFileSync } = await import('node:fs');
		for (const f of ['api/b.ts', 'src/lib/publicBook.ts', 'src/lib/googleMatch.ts']) {
			const src = readFileSync(f, 'utf8');
			expect(src).not.toMatch(/from\s+['"][^'"]*(supabase|\$env|data\.ts|settings|auth)/i);
			expect(src).not.toMatch(/import\.meta\.env/);
			const envReads = src.match(/process\.env\.\w+/g) ?? [];
			expect(envReads.every((e) => e === 'process.env.PUBLIC_GOOGLE_BOOKS_KEY')).toBe(true);
		}
	});
});
