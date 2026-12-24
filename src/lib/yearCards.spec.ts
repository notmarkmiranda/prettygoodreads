import { describe, expect, it } from 'vitest';
import { yearFacts as example } from './contracts/examples.ts';
import { CARD_IDS, type YearFacts } from './contracts/yearFacts.ts';
import { READER_TYPE_LINES, shortDate, yearCards } from './yearCards.ts';
import { READER_TYPES, buildYearFacts } from './yearInPages.ts';

const empty = buildYearFacts({ books: [], days: [], displayName: null }, 2026, '2026-12-22');
const withFacts = (p: Partial<YearFacts>): YearFacts => ({ ...example, ...p });
const ids = (f: YearFacts) => yearCards(f).map((c) => c.id);
const get = (f: YearFacts, id: string) => yearCards(f).find((c) => c.id === id);

describe('yearCards', () => {
	it('shows every card for a full year, in order', () => {
		expect(ids(example)).toEqual([...CARD_IDS]);
	});

	it('nothing at all: no cards', () => {
		expect(yearCards(empty)).toEqual([]);
	});

	it('writes the template lines from the facts', () => {
		const c = Object.fromEntries(yearCards(example).map((x) => [x.id, x]));
		expect(c.intro.line).toBe('Mark, here\u2019s your 2026 in pages.');
		expect(c.bigNumber.big).toBe('4 books');
		expect(c.bigNumber.line).toBe('4 books and 1,030 pages.');
		expect(c.bigNumber.detail).toBe('1,223 pages logged in Good Pages.');
		expect(c.busiestMonth.line).toBe('October was your month: 649 pages.');
		expect(c.busiestMonth.detail).toBe('1 book finished.');
		expect(c.streak.line).toBe('12 days in a row with a log, Oct 1 to Oct 12.');
		expect(c.streak.detail).toBe('Your best day: 96 pages on Oct 11.');
		expect(c.favorite.line).toBe('You loved Piranesi by Susanna Clarke, and read it in 6 days.');
		expect(c.favorite.book?.title).toBe('Piranesi');
		expect(c.topAuthorOrTag.line).toBe('2 books tagged fantasy.');
		expect(c.didNotLand.line).toBe('The Midnight Library didn\u2019t land, and that\u2019s fine.');
		expect(c.readerType.big).toBe('The Sprinter');
		expect(c.readerType.line).toBe(READER_TYPE_LINES.sprinter);
		expect(c.coverWall.books).toHaveLength(4);
	});

	it('never shows a zero or empty value', () => {
		const one = buildYearFacts(
			{
				books: [
					{
						id: 'a',
						title: 'Only',
						author: null,
						cover_url: null,
						total_pages: null,
						status: 'finished',
						started_on: '2026-03-03',
						finished_on: '2026-03-03',
						rating: null,
						tags: [],
						reread_of: null
					}
				],
				days: [],
				displayName: null
			},
			2026,
			'2026-12-22'
		);
		const cards = yearCards(one);
		expect(cards.map((c) => c.id)).toEqual(['intro', 'bigNumber', 'readerType', 'coverWall']);
		for (const c of cards) {
			const text = [c.eyebrow, c.big, c.line, c.detail ?? ''].join(' ');
			expect(text).not.toMatch(/\b0 (books?|pages?|days?)\b/);
			expect(text).not.toMatch(/null|undefined|NaN/);
		}
		expect(cards[1].line).toBe('You finished 1 book.');
		expect(cards[1].detail).toBeUndefined();
		expect(cards[0].line).toBe('Here\u2019s your 2026 in pages.');
	});

	it('logs but no finishes: logged pages as the big number', () => {
		const f = withFacts({
			booksFinished: 0,
			finishedPages: 0,
			booksWithoutPages: 0,
			busiestMonth: null,
			favorite: null,
			didNotLand: null,
			topAuthor: null,
			topTag: null,
			books: []
		});
		expect(ids(f)).toEqual(['intro', 'bigNumber', 'streak']);
		expect(get(f, 'bigNumber')?.big).toBe('1,223 pages');
	});

	it('skips the busiest month with a single finish and a 1-day streak', () => {
		const f = withFacts({
			booksFinished: 1,
			longestStreak: { days: 1, from: '2026-03-03', to: '2026-03-03' }
		});
		expect(ids(f)).not.toContain('busiestMonth');
		expect(ids(f)).not.toContain('streak');
	});

	it('busiest month without logged pages uses finished pages, or no number', () => {
		const m = { month: 3, booksFinished: 2, finishedPages: 500, loggedPages: 0 };
		expect(get(withFacts({ busiestMonth: m }), 'busiestMonth')?.line).toBe(
			'March was your month: 500 pages.'
		);
		expect(get(withFacts({ busiestMonth: { ...m, finishedPages: 0 } }), 'busiestMonth')?.line).toBe(
			'March was your month.'
		);
	});

	it('streak without a busiest day has no detail', () => {
		expect(get(withFacts({ busiestDay: null }), 'streak')?.detail).toBeUndefined();
	});

	it('author beats tag; a tag on one book is skipped', () => {
		const a = withFacts({ topAuthor: { name: 'Matt Dinniman', books: 3 } });
		expect(get(a, 'topAuthorOrTag')?.line).toBe('You read 3 books by Matt Dinniman.');
		expect(ids(withFacts({ topTag: { tag: 'x', books: 1 } }))).not.toContain('topAuthorOrTag');
		expect(ids(withFacts({ topTag: null }))).not.toContain('topAuthorOrTag');
	});

	it('favorite without a real start leaves out the days', () => {
		const f = withFacts({ favorite: { ...example.favorite, daysTaken: null, author: null } });
		expect(get(f, 'favorite')?.line).toBe('You loved Piranesi.');
	});

	it('the didn\u2019t-land card stays kind', () => {
		const c = get(example, 'didNotLand')!;
		const text = `${c.eyebrow} ${c.line} ${c.detail}`.toLowerCase();
		expect(text).not.toMatch(/hate|bad|worst|awful|terrible|waste/);
	});

	it('has a line for every reader type, and never says Wrapped', () => {
		for (const t of READER_TYPES) expect(READER_TYPE_LINES[t.id]).toBeTruthy();
		const all = JSON.stringify(yearCards(example)) + JSON.stringify(READER_TYPE_LINES);
		expect(all.toLowerCase()).not.toContain('wrapped');
	});

	it('follows a custom order', () => {
		expect(yearCards(example, ['coverWall', 'intro']).map((c) => c.id)).toEqual([
			'coverWall',
			'intro'
		]);
	});

	it('shortDate reads the local date as written', () => {
		expect(shortDate('2026-01-01')).toBe('Jan 1');
		expect(shortDate('2026-12-31')).toBe('Dec 31');
	});
});
