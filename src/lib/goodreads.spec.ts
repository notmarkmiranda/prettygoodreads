import { describe, expect, it } from 'vitest';
import {
	bookKey,
	goodreadsDate,
	GoodreadsFormatError,
	parseGoodreads,
	isbnBackfill,
	isbnBackfillGap,
	ratingBackfill,
	planImport,
	shelfStatus,
	toBookRow
} from './goodreads';

// Shape of a real Goodreads "Export Library" file (columns trimmed to the ones that vary).
const CSV = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
54493401,Project Hail Mary,Andy Weir,"Weir, Andy",,"=""0593135202""","=""9780593135204""",5,4.52,Ballantine Books,Hardcover,476,2021,2021,2026/09/09,2026/08/30,,,read,"Loved it, ""amazing""",,,1,0
42036538,"Dungeon Crawler Carl (Dungeon Crawler Carl, #1)",Matt Dinniman,"Dinniman, Matt",,"=""""","=""""",4,4.42,,Kindle Edition,454,2020,2020,,2026/07/01,,,read,,,,1,0
58372390,Flawless Consulting,Peter Block,"Block, Peter",,"=""0470620749""","=""9780470620748""",0,4.05,Pfeiffer,Hardcover,352,2011,1981,,2026/11/25,,,currently-reading,,,,0,0
60784644,The Wager,David Grann,"Grann, David",,,,0,4.18,,Hardcover,352,2023,2023,,2026/11/15,,,to-read,,,,0,0
13079982,Tomorrow and Tomorrow,Gabrielle Zevin,"Zevin, Gabrielle",,,,0,4.2,,Hardcover,416,2022,2022,,2026/10/01,,,to-read,,,,0,0
11111,The Soul of Discipline,Kevin Seuss,"Seuss, Kevin",,,,0,4,,Paperback,336,2024,2024,,2026/09/10,did-not-finish,,did-not-finish,,,,0,0
22222,Some Cookbook,Jane Doe,"Doe, Jane",,,,0,4,,Paperback,200,2024,2024,,2026/01/01,cookbooks,,cookbooks,,,,0,0
`;

const ALL = { finished: true, reading: true, up_next: true, abandoned: true };

describe('parseGoodreads', () => {
	const books = parseGoodreads(CSV);

	it('reads every row, including quoted commas and quotes', () => {
		expect(books).toHaveLength(7);
		expect(books[1].title).toBe('Dungeon Crawler Carl (Dungeon Crawler Carl, #1)');
	});

	it('maps fields: pages, ISBN, dates, shelf', () => {
		expect(books[0]).toMatchObject({
			goodreadsId: '54493401',
			author: 'Andy Weir',
			pages: 476,
			isbn: '9780593135204',
			status: 'finished',
			dateRead: '2026-09-09',
			dateAdded: '2026-08-30'
		});
		expect(books[1].isbn).toBeNull();
	});

	it('maps shelves, including a custom did-not-finish shelf', () => {
		expect(books.map((b) => b.status)).toEqual([
			'finished',
			'finished',
			'reading',
			'up_next',
			'up_next',
			'abandoned',
			null
		]);
		expect(shelfStatus('DNF')).toBe('abandoned');
		expect(shelfStatus('abandoned-2025')).toBe('abandoned');
	});

	it('rejects a file that is not a Goodreads export', () => {
		expect(() => parseGoodreads('name,email\nx,y\n')).toThrow(GoodreadsFormatError);
		expect(() => parseGoodreads('')).toThrow(GoodreadsFormatError);
	});

	it('parses dates leniently', () => {
		expect(goodreadsDate('2026/3/5')).toBe('2026-03-05');
		expect(goodreadsDate('')).toBeNull();
	});
});

describe('planImport', () => {
	const books = parseGoodreads(CSV);

	it('skips books already in the app by title and author, ignoring series suffixes', () => {
		const existing = [
			{ title: 'Project Hail Mary', author: 'Andy Weir', external_id: null },
			{ title: 'Dungeon Crawler Carl', author: 'Matt Dinniman', external_id: null }
		];
		const plan = planImport(books, existing, ALL);
		expect(plan.duplicates.map((b) => b.title)).toEqual([
			'Project Hail Mary',
			'Dungeon Crawler Carl (Dungeon Crawler Carl, #1)'
		]);
		expect(plan.unmapped.map((b) => b.title)).toEqual(['Some Cookbook']);
		expect(plan.counts).toEqual({ finished: 0, reading: 1, up_next: 2, abandoned: 1 });
	});

	it('matches books with no author by title (books from the old sheet)', () => {
		const existing = [{ title: 'Project Hail Mary', author: null, external_id: null }];
		const plan = planImport(books, existing, ALL);
		expect(plan.duplicates.map((b) => b.title)).toEqual(['Project Hail Mary']);
	});

	it('keeps same-title books by different authors', () => {
		const existing = [{ title: 'Project Hail Mary', author: 'Someone Else', external_id: null }];
		expect(planImport(books, existing, ALL).duplicates).toEqual([]);
	});

	it('skips books imported before, by Goodreads ID', () => {
		const plan = planImport(
			books,
			[{ title: 'renamed', author: null, external_id: 'goodreads:60784644' }],
			ALL
		);
		expect(plan.duplicates.map((b) => b.title)).toContain('The Wager');
	});

	it('respects the shelf choices', () => {
		const plan = planImport(books, [], { ...ALL, finished: false });
		expect(plan.counts.finished).toBe(0);
		expect(plan.toImport.some((b) => b.status === 'finished')).toBe(false);
	});

	it('orders Up next oldest-added first, after the other books', () => {
		const plan = planImport(books, [], ALL);
		expect(plan.toImport.slice(-2).map((b) => b.title)).toEqual([
			'Tomorrow and Tomorrow',
			'The Wager'
		]);
	});

	it('normalizes keys', () => {
		expect(bookKey('The Wager!', 'David  Grann')).toBe(bookKey('the wager', 'david grann'));
	});
});

describe('toBookRow', () => {
	const [phm, dcc, flawless, wager] = parseGoodreads(CSV);
	const today = '2026-11-29';

	it('finished: dated by Date Read, no goal or logs', () => {
		expect(toBookRow(phm, today)).toMatchObject({
			status: 'finished',
			started_on: '2026-09-09',
			finished_on: '2026-09-09',
			total_pages: 476,
			external_id: 'goodreads:54493401',
			isbn: '9780593135204',
			goal_type: null
		});
	});

	it('finished without a Date Read falls back to Date Added', () => {
		expect(toBookRow(dcc, today)).toMatchObject({ finished_on: '2026-07-01' });
	});

	it('currently reading starts on Date Added; to-read goes to Up next', () => {
		expect(toBookRow(flawless, today)).toMatchObject({
			status: 'reading',
			started_on: '2026-11-25'
		});
		expect(toBookRow(wager, today)).toMatchObject({ status: 'up_next', finished_on: null });
	});
});

describe('isbnBackfill', () => {
	const books = parseGoodreads(CSV);

	it('fills ISBNs on books imported earlier, matched by Goodreads ID', () => {
		const existing = [
			{ id: 'a', external_id: 'goodreads:54493401', isbn: null },
			{ id: 'b', external_id: 'goodreads:58372390', isbn: '9780470620748' },
			{ id: 'c', external_id: 'goodreads:42036538', isbn: null },
			{ id: 'd', external_id: null, isbn: null }
		];
		expect(isbnBackfill(books, existing)).toEqual([{ id: 'a', isbn: '9780593135204' }]);
	});
});

describe('isbnBackfillGap', () => {
	it('counts imported books missing an ISBN that the file has none for either', () => {
		const books = parseGoodreads(CSV);
		const existing = [
			{ external_id: 'goodreads:54493401', isbn: null }, // file has ISBN
			{ external_id: 'goodreads:42036538', isbn: null }, // file ISBN is empty
			{ external_id: 'goodreads:60784644', isbn: null } // file has no ISBN column value
		];
		expect(isbnBackfillGap(books, existing)).toEqual({ missingInApp: 3, missingInFile: 2 });
	});
});

describe('ratings', () => {
	const books = parseGoodreads(CSV);

	it('reads My Rating as a thumb (0 = unrated)', () => {
		expect(books.map((b) => b.rating)).toEqual(['up', 'up', null, null, null, null, null]);
	});

	it('only finished or abandoned rows carry a rating', () => {
		const [phm] = books;
		expect(toBookRow(phm, '2026-11-29').rating).toBe('up');
		expect(toBookRow({ ...books[3], rating: 'up' }, '2026-11-29').rating).toBeNull();
	});

	it('backfills unrated finished books imported earlier, matched by Goodreads ID', () => {
		const existing = [
			{ id: 'a', external_id: 'goodreads:54493401', status: 'finished', rating: null },
			// already rated in the app: kept
			{ id: 'b', external_id: 'goodreads:42036538', status: 'finished', rating: 'meh' as const },
			// Up next: not ratable
			{ id: 'c', external_id: 'goodreads:60784644', status: 'up_next', rating: null }
		];
		const withWager = [...books, { ...books[3], rating: 'down' as const }];
		expect(ratingBackfill(withWager, existing)).toEqual([{ id: 'a', rating: 'up' }]);
	});
});
