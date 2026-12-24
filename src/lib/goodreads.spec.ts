import { describe, expect, it } from 'vitest';
import {
	applyShelfMap,
	bookExtras,
	bookKey,
	guessShelfStatus,
	metaBackfill,
	recommenderFromShelf,
	shelfSummary,
	shelfTag,
	unmappedShelves,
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
			goal_type: null,
			finished_on_estimated: false
		});
	});

	it('finished without a Date Read falls back to Date Added', () => {
		expect(toBookRow(dcc, today)).toMatchObject({
			finished_on: '2026-07-01',
			finished_on_estimated: true
		});
	});

	it('currently reading starts on Date Added; to-read goes to Up next', () => {
		expect(toBookRow(flawless, today)).toMatchObject({
			status: 'reading',
			started_on: '2026-11-25'
		});
		expect(toBookRow(wager, today)).toMatchObject({
			status: 'up_next',
			finished_on: null,
			finished_on_estimated: false
		});
		expect(toBookRow(flawless, today).finished_on_estimated).toBe(false);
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

// A smaller file with shelves of your own: topics, recommenders and a parked shelf.
const SHELVES_CSV = `Book Id,Title,Author,My Rating,Number of Pages,Date Read,Date Added,Bookshelves,Exclusive Shelf
1,Eager,Ben Goldfarb,0,320,,2026/12/01,"to-read, ux-books, rec-nate",to-read
2,Piranesi,Susanna Clarke,5,272,2026/11/01,2026/10/01,"read, founding-fathers, rec-from-alex-albright",read
3,The Dying Earth,Jack Vance,0,156,,2026/06/02,"rec-rj, started-but-paused",started-but-paused
4,Some Book,Someone,0,100,,2026/06/03,"cookbooks",cookbooks
`;

describe('shelves', () => {
	const books = parseGoodreads(SHELVES_CSV);

	it('reads your own shelves, not the built-in or exclusive ones', () => {
		expect(books[0].shelves).toEqual(['ux-books', 'rec-nate']);
		expect(books[1].shelves).toEqual(['founding-fathers', 'rec-from-alex-albright']);
		expect(books[2].shelves).toEqual(['rec-rj']);
		expect(books[3].shelves).toEqual([]);
	});

	it('guesses where books on other exclusive shelves go', () => {
		expect(guessShelfStatus('started-but-paused')).toBe('up_next');
		expect(guessShelfStatus('on-hold')).toBe('up_next');
		expect(guessShelfStatus('abandoned-2025')).toBe('abandoned');
		expect(guessShelfStatus('cookbooks')).toBe('skip');
		expect(unmappedShelves(books)).toEqual([
			{ shelf: 'cookbooks', count: 1, guess: 'skip' },
			{ shelf: 'started-but-paused', count: 1, guess: 'up_next' }
		]);
	});

	it('applies the choice made for each unknown shelf', () => {
		const mapped = applyShelfMap(books, { 'started-but-paused': 'reading', cookbooks: 'skip' });
		expect(mapped.map((b) => b.status)).toEqual(['up_next', 'finished', 'reading', null]);
		// Known shelves are never overridden.
		expect(applyShelfMap(books, { 'to-read': 'finished' })[0].status).toBe('up_next');
	});

	it('turns recommender shelves into names', () => {
		expect(recommenderFromShelf('rec-nate')).toBe('Nate');
		expect(recommenderFromShelf('rec-from-alex-albright')).toBe('Alex Albright');
		expect(recommenderFromShelf('rec-michael-c')).toBe('Michael C');
		expect(recommenderFromShelf('rec-rj')).toBe('RJ');
		expect(recommenderFromShelf('recommended-by-ana')).toBe('Ana');
		expect(recommenderFromShelf('ux-books')).toBeNull();
		expect(recommenderFromShelf('rec-')).toBeNull();
	});

	it('turns other shelves into tags', () => {
		expect(shelfTag('founding-fathers')).toBe('founding fathers');
		expect(shelfTag('ux_books')).toBe('ux books');
	});

	it('splits your shelves into recommenders and topics, most used first', () => {
		expect(shelfSummary(books)).toEqual({
			recs: [
				{ shelf: 'rec-from-alex-albright', name: 'Alex Albright', count: 1 },
				{ shelf: 'rec-nate', name: 'Nate', count: 1 },
				{ shelf: 'rec-rj', name: 'RJ', count: 1 }
			],
			tags: [
				{ shelf: 'founding-fathers', tag: 'founding fathers', count: 1 },
				{ shelf: 'ux-books', tag: 'ux books', count: 1 }
			]
		});
	});

	const choices = {
		tagShelves: new Set(['ux-books']),
		recNames: new Map([
			['rec-nate', 'Nate'],
			['rec-rj', 'R. J.']
		])
	};

	it('works out tags and recommender for a book, only for chosen shelves', () => {
		expect(bookExtras(books[0], choices)).toEqual({ tags: ['ux books'], referred_by: 'Nate' });
		expect(bookExtras(books[1], choices)).toEqual({ tags: [], referred_by: null });
		expect(bookExtras(books[2], choices)).toEqual({ tags: [], referred_by: 'R. J.' });
	});

	it('carries them onto new book rows', () => {
		const row = toBookRow(books[0], '2026-12-21', bookExtras(books[0], choices));
		expect(row).toMatchObject({ tags: ['ux books'], referred_by: 'Nate' });
		expect(toBookRow(books[0], '2026-12-21')).not.toHaveProperty('tags');
	});

	it('adds tags and fills an empty recommender on books imported earlier', () => {
		const existing = [
			// has the tag already, no recommender: only the recommender is added
			{ id: 'a', external_id: 'goodreads:1', tags: ['ux books'], referred_by: null },
			// has its own recommender: kept; gains the tag
			{ id: 'b', external_id: 'goodreads:3', tags: ['sci-fi'], referred_by: 'Mike' },
			// not in the file
			{ id: 'c', external_id: 'goodreads:99', tags: [], referred_by: null }
		];
		const both = { ...choices, tagShelves: new Set(['ux-books', 'rec-rj']) };
		expect(metaBackfill(books, existing, choices)).toEqual([{ id: 'a', referred_by: 'Nate' }]);
		expect(metaBackfill(books, existing, both)).toEqual([
			{ id: 'a', referred_by: 'Nate' },
			{ id: 'b', tags: ['sci-fi', 'rec rj'] }
		]);
	});
});
