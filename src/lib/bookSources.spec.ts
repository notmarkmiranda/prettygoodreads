import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureOpenLibrary, lookupIsbn, type BookResult } from './openlibrary';
import { fromVolume, googleCover, googleQuery } from './googlebooks';
import { mergeResults, rankByQuery } from './searchMerge';

const ISBN = '9780306406157';
const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const booksApiEntry = {
	key: '/books/OL1M',
	title: 'Situated',
	authors: [{ name: 'Angela Duckworth' }],
	number_of_pages: 320,
	cover: { medium: 'http://covers.openlibrary.org/b/id/9-M.jpg' }
};

afterEach(() => vi.unstubAllGlobals());

function stubFetch(handler: (url: string) => Response) {
	const calls: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (u: URL | string) => {
			calls.push(String(u));
			return handler(String(u));
		})
	);
	return calls;
}

describe('lookupIsbn', () => {
	it('uses the search index when it has the ISBN', async () => {
		const calls = stubFetch(() =>
			json({ docs: [{ key: '/works/OL1W', title: 'Situated', author_name: ['Angela Duckworth'] }] })
		);
		const r = await lookupIsbn(ISBN);
		expect(r[0]).toMatchObject({ externalId: '/works/OL1W', isbn: ISBN });
		expect(calls).toHaveLength(1);
	});

	it('falls back to the catalog when the index lags', async () => {
		stubFetch((u) =>
			u.includes('search.json') ? json({ docs: [] }) : json({ [`ISBN:${ISBN}`]: booksApiEntry })
		);
		expect(await lookupIsbn(ISBN)).toEqual([
			{
				externalId: '/books/OL1M',
				title: 'Situated',
				author: 'Angela Duckworth',
				coverUrl: 'https://covers.openlibrary.org/b/id/9-M.jpg',
				pages: 320,
				authors: ['Angela Duckworth'],
				isbn: ISBN,
				subjects: []
			}
		]);
	});

	it('asks Open Library to import a missing ISBN, then reads the catalog again', async () => {
		let imported = false;
		const calls = stubFetch((u) => {
			if (u.includes('search.json')) return json({ docs: [] });
			if (u.includes('/isbn/')) {
				imported = true;
				return json({ key: '/books/OL1M' });
			}
			return json(imported ? { [`ISBN:${ISBN}`]: booksApiEntry } : {});
		});
		const r = await lookupIsbn(ISBN, { importMissing: true });
		expect(r[0].title).toBe('Situated');
		expect(calls.filter((c) => c.includes('/api/books'))).toHaveLength(2);
	});

	it("doesn't import unless asked (the background matcher stays at two requests)", async () => {
		const calls = stubFetch((u) => (u.includes('search.json') ? json({ docs: [] }) : json({})));
		expect(await lookupIsbn(ISBN)).toEqual([]);
		expect(calls.some((c) => c.includes('/isbn/'))).toBe(false);
	});

	it('returns nothing when the import fails', async () => {
		stubFetch((u) =>
			u.includes('search.json')
				? json({ docs: [] })
				: u.includes('/isbn/')
					? json({}, 404)
					: json({})
		);
		expect(await lookupIsbn(ISBN, { importMissing: true })).toEqual([]);
	});
});

describe('request time limit', () => {
	it('gives every server-side Open Library request a timeout signal', async () => {
		const signals: (AbortSignal | undefined)[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_u: URL | string, init?: RequestInit) => {
				signals.push(init?.signal ?? undefined);
				return json({ docs: [] });
			})
		);
		configureOpenLibrary({ userAgent: 'test', timeoutMs: 15_000 });
		try {
			await lookupIsbn(ISBN);
		} finally {
			configureOpenLibrary({ userAgent: 'test' }); // back to no timeout for other tests
		}
		expect(signals.length).toBe(2);
		expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
	});
});

describe('Google Books', () => {
	it('maps a volume, preferring ISBN-13 and an https cover without the curl', () => {
		expect(
			fromVolume({
				id: 'abc',
				volumeInfo: {
					title: 'Situated',
					authors: ['Angela Duckworth'],
					pageCount: 320,
					imageLinks: { thumbnail: 'http://books.google.com/x?id=abc&zoom=1&edge=curl' },
					industryIdentifiers: [
						{ type: 'ISBN_10', identifier: '0306406152' },
						{ type: 'ISBN_13', identifier: ISBN }
					]
				}
			})
		).toEqual({
			externalId: 'google:abc',
			title: 'Situated',
			author: 'Angela Duckworth',
			coverUrl: 'https://books.google.com/x?id=abc&zoom=1',
			pages: 320,
			authors: ['Angela Duckworth'],
			categories: [],
			isbn: ISBN
		});
	});
	it('converts an ISBN-10-only volume and treats a 0 page count as unknown', () => {
		const r = fromVolume({
			id: 'x',
			volumeInfo: {
				title: 'T',
				pageCount: 0,
				industryIdentifiers: [{ type: 'ISBN_10', identifier: '0306406152' }]
			}
		});
		expect(r).toMatchObject({ isbn: ISBN, pages: null, coverUrl: null, author: null });
	});
	it('builds quoted title + author queries without subtitles or series', () => {
		expect(googleQuery({ title: 'Situated: Find the People', author: 'Angela Duckworth' })).toBe(
			'intitle:"Situated" inauthor:"Angela Duckworth"'
		);
		expect(
			googleQuery({ title: 'Dungeon Crawler Carl (Dungeon Crawler Carl, #1)', author: null })
		).toBe('intitle:"Dungeon Crawler Carl"');
		expect(googleQuery({ isbn: ISBN })).toBe(`isbn:${ISBN}`);
	});
	it('skips a volume with no title', () => {
		expect(fromVolume({ id: 'x', volumeInfo: {} })).toBeNull();
		expect(googleCover(undefined)).toBeNull();
	});
});

const r = (title: string, author: string | null, extra: Partial<BookResult> = {}): BookResult => ({
	externalId: `${title}|${author}`,
	title,
	author,
	coverUrl: null,
	pages: null,
	authors: author ? [author] : [],
	...extra
});

describe('mergeResults', () => {
	it('adds books only Google has after Open Library results', () => {
		const out = mergeResults([r('Grit', 'Angela Duckworth')], [r('Situated', 'Angela Duckworth')]);
		expect(out.map((x) => x.title)).toEqual(['Grit', 'Situated']);
	});
	it('fills a duplicate’s missing cover, pages and ISBN instead of listing it twice', () => {
		const out = mergeResults(
			[r('Situated', 'Angela Duckworth', { coverUrl: 'ol.jpg' })],
			[
				r('Situated: Find the People', 'A. Duckworth', {
					coverUrl: 'g.jpg',
					pages: 320,
					isbn: ISBN
				})
			]
		);
		expect(out).toHaveLength(1);
		expect(out[0]).toMatchObject({ coverUrl: 'ol.jpg', pages: 320, isbn: ISBN });
	});
	it('keeps the Google volume ID on a merged duplicate, for sharing', () => {
		const out = mergeResults(
			[r('Grit', 'Angela Duckworth', { externalId: '/works/OL17816155W' })],
			[r('Grit', 'Angela Duckworth', { externalId: 'google:abcdefghijkl' })]
		);
		expect(out).toHaveLength(1);
		expect(out[0]).toMatchObject({ externalId: '/works/OL17816155W', googleId: 'abcdefghijkl' });
	});
	it('keeps same-titled books by different authors apart', () => {
		expect(
			mergeResults([r('Situated', 'Lucy Suchman')], [r('Situated', 'Angela Duckworth')])
		).toHaveLength(2);
	});
});

describe('rankByQuery', () => {
	it('puts the result matching every typed word first, otherwise keeping order', () => {
		const list = [
			r('Situated Learning', 'Jean Lave'),
			r('Situated', 'Lucy Suchman'),
			r('Situated', 'Angela Duckworth')
		];
		expect(rankByQuery(list, 'situated duckworth').map((x) => x.author)).toEqual([
			'Angela Duckworth',
			'Jean Lave',
			'Lucy Suchman'
		]);
	});
});
