import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays } from './progress.ts';
import { streaks } from './challenges.ts';
import { CARD_IDS } from './contracts/yearFacts.ts';
import { yearFacts as exampleFacts } from './contracts/examples.ts';
import {
	READER_TYPES,
	bannerYear,
	buildYearFacts,
	clampCutoff,
	daysTaken,
	longestRun,
	pickFavorite,
	readerTypeId,
	recapCutoff,
	savedFacts,
	finishedSinceRecap,
	sinceRecapText,
	type YearBook,
	type YearDay,
	type YearInput
} from './yearInPages.ts';

let seq = 0;
function book(p: Partial<YearBook> = {}): YearBook {
	seq++;
	return {
		id: `b${seq}`,
		title: `Book ${seq}`,
		author: `Author ${seq}`,
		cover_url: null,
		total_pages: 300,
		status: 'finished',
		started_on: '2026-03-01',
		finished_on: '2026-03-10',
		rating: null,
		tags: [],
		reread_of: null,
		...p
	};
}

const day = (book_id: string, logged_on: string, pages: number | null): YearDay => ({
	book_id,
	logged_on,
	pages
});

const input = (books: YearBook[], days: YearDay[] = [], displayName: string | null = null) =>
	({ books, days, displayName }) satisfies YearInput;

const build = (i: YearInput, cutoff = '2026-12-22') => buildYearFacts(i, 2026, cutoff);

describe('buildYearFacts', () => {
	it('0 books, no logs: empty facts with 12 zero months and nulls', () => {
		const f = build(input([]));
		expect(f).toMatchObject({
			version: 1,
			year: 2026,
			cutoff: '2026-12-22',
			displayName: null,
			booksFinished: 0,
			finishedPages: 0,
			booksWithoutPages: 0,
			estimatedLeftOut: 0,
			loggedPages: 0,
			daysLogged: 0,
			busiestMonth: null,
			longestStreak: null,
			busiestDay: null,
			favorite: null,
			topAuthor: null,
			topTag: null,
			didNotLand: null,
			books: []
		});
		expect(f.months).toHaveLength(12);
		expect(f.months.map((m) => m.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
		expect(f.months.every((m) => !m.booksFinished && !m.finishedPages && !m.loggedPages)).toBe(
			true
		);
		expect(f.readerType).toEqual({ id: 'fresh-start', name: 'The Fresh Start' });
	});

	it('1 book with logs', () => {
		const b = book({
			title: 'Piranesi',
			author: ' Susanna Clarke ',
			total_pages: 272,
			cover_url: 'https://covers.openlibrary.org/b/id/1-M.jpg',
			started_on: '2026-10-07',
			finished_on: '2026-10-12',
			rating: 'up',
			tags: ['fantasy']
		});
		const days = [
			day(b.id, '2026-10-07', 40.4),
			day(b.id, '2026-10-08', 60.3),
			day(b.id, '2026-10-10', 171.6)
		];
		const f = build(input([b], days, '  Mark '));
		expect(f.displayName).toBe('Mark');
		expect(f.booksFinished).toBe(1);
		expect(f.finishedPages).toBe(272);
		expect(f.loggedPages).toBe(272); // 272.3 rounded once
		expect(f.daysLogged).toBe(3);
		expect(f.months[9]).toEqual({
			month: 10,
			booksFinished: 1,
			finishedPages: 272,
			loggedPages: 272
		});
		expect(f.busiestMonth).toEqual(f.months[9]);
		expect(f.longestStreak).toEqual({ days: 2, from: '2026-10-07', to: '2026-10-08' });
		expect(f.busiestDay).toEqual({ date: '2026-10-10', pages: 172 });
		expect(f.favorite).toEqual({
			id: b.id,
			title: 'Piranesi',
			author: 'Susanna Clarke',
			pages: 272,
			coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
			finishedOn: '2026-10-12',
			rating: 'up',
			daysTaken: 6,
			reread: false
		});
		expect(f.topAuthor).toBeNull(); // needs 2 books
		expect(f.topTag).toEqual({ tag: 'fantasy', books: 1 });
		expect(f.didNotLand).toBeNull();
		expect(f.books).toHaveLength(1);
	});

	it('no ratings: no favorite and no didNotLand', () => {
		const f = build(input([book(), book(), book({ rating: 'meh' })]));
		expect(f.favorite).toBeNull();
		expect(f.didNotLand).toBeNull();
		expect(f.booksFinished).toBe(3);
	});

	it('no logs (Goodreads-only): no log facts, daysTaken null, favorite falls back to most recent', () => {
		const books = [
			book({ started_on: '2026-02-01', finished_on: '2026-02-01', rating: 'up', title: 'Early' }),
			book({ started_on: '2026-06-09', finished_on: '2026-06-09', rating: 'up', title: 'Late' }),
			book({ started_on: '2026-04-02', finished_on: '2026-04-02', rating: 'down' })
		];
		const f = build(input(books));
		expect(f.loggedPages).toBe(0);
		expect(f.daysLogged).toBe(0);
		expect(f.longestStreak).toBeNull();
		expect(f.busiestDay).toBeNull();
		expect(f.books.every((b) => b.daysTaken === null)).toBe(true);
		expect(f.favorite?.title).toBe('Late');
		expect(f.didNotLand?.finishedOn).toBe('2026-04-02');
		// Busiest month tie on books and logged pages: the earliest month stays.
		expect(f.busiestMonth?.month).toBe(2);
	});

	it('favorite: fastest real start wins over a faster-looking import', () => {
		const imported = book({
			started_on: '2026-05-05',
			finished_on: '2026-05-05',
			rating: 'up',
			title: 'Imported'
		});
		const slow = book({
			started_on: '2026-01-01',
			finished_on: '2026-01-20',
			rating: 'up',
			title: 'Slow'
		});
		const fast = book({
			started_on: '2026-03-01',
			finished_on: '2026-03-04',
			rating: 'up',
			title: 'Fast'
		});
		const f = build(input([imported, slow, fast], [day(slow.id, '2026-01-02', 10)]));
		expect(f.books.find((b) => b.title === 'Imported')?.daysTaken).toBeNull();
		// No logs but a real start (started before the finish): still timed.
		expect(f.books.find((b) => b.title === 'Fast')?.daysTaken).toBe(4);
		expect(f.books.find((b) => b.title === 'Slow')?.daysTaken).toBe(20);
		expect(f.favorite?.title).toBe('Fast');
	});

	it('500+ books', () => {
		const books: YearBook[] = [];
		const days: YearDay[] = [];
		for (let i = 0; i < 520; i++) {
			const finished = addDays('2026-01-01', i % 355);
			const b = book({
				started_on: addDays(finished, -2),
				finished_on: finished,
				total_pages: i % 10 === 0 ? null : 200,
				author: `Author ${i % 7}`,
				rating: i % 3 === 0 ? 'up' : null
			});
			books.push(b);
			days.push(day(b.id, finished, 100.5));
		}
		const f = build(input(books, days));
		expect(f.booksFinished).toBe(520);
		expect(f.booksWithoutPages).toBe(52);
		expect(f.finishedPages).toBe(468 * 200);
		expect(f.months.reduce((s, m) => s + m.booksFinished, 0)).toBe(520);
		expect(f.loggedPages).toBe(Math.round(520 * 100.5));
		expect(f.daysLogged).toBe(355);
		expect(f.longestStreak).toEqual({ days: 355, from: '2026-01-01', to: '2026-12-21' });
		expect(f.topAuthor?.books).toBe(75);
		expect(f.readerType.id).toBe('devourer');
		expect(f.books.map((b) => b.finishedOn)).toEqual(
			[...f.books.map((b) => b.finishedOn)].sort().reverse()
		);
	});

	it('a year with only DNFs: nothing counts as finished', () => {
		const a = book({ status: 'abandoned', finished_on: null, rating: 'down' });
		const r = book({ status: 'reading', finished_on: null });
		const f = build(input([a, r], [day(a.id, '2026-04-01', 30), day(a.id, '2026-04-02', 20)]));
		expect(f.booksFinished).toBe(0);
		expect(f.books).toEqual([]);
		expect(f.didNotLand).toBeNull();
		expect(f.busiestMonth).toBeNull();
		// Their logged reading still counts as reading done.
		expect(f.loggedPages).toBe(50);
		expect(f.longestStreak?.days).toBe(2);
	});

	it('books spanning New Year count by finish date; logs count in their own year', () => {
		const b = book({ started_on: '2025-12-20', finished_on: '2026-01-03' });
		const c = book({ started_on: '2026-12-15', finished_on: '2027-01-02' });
		const days = [
			day(b.id, '2025-12-30', 100),
			day(b.id, '2025-12-31', 50),
			day(b.id, '2026-01-01', 25),
			day(b.id, '2026-01-02', 25)
		];
		const f26 = build(input([b, c], days));
		expect(f26.books.map((x) => x.id)).toEqual([b.id]);
		expect(f26.books[0].daysTaken).toBe(15);
		expect(f26.loggedPages).toBe(50);
		expect(f26.longestStreak).toEqual({ days: 2, from: '2026-01-01', to: '2026-01-02' });
		const f25 = buildYearFacts(input([b, c], days), 2025, '2025-12-31');
		expect(f25.booksFinished).toBe(0);
		expect(f25.loggedPages).toBe(150);
		const f27 = buildYearFacts(input([b, c], days), 2027, '2027-12-31');
		expect(f27.books.map((x) => x.id)).toEqual([c.id]);
	});

	it('rereads: each copy counts', () => {
		const first = book({ title: 'Dune', author: 'Frank Herbert', finished_on: '2026-02-01' });
		const again = book({
			title: 'Dune',
			author: 'Frank Herbert',
			finished_on: '2026-09-01',
			reread_of: first.id
		});
		const f = build(input([first, again]));
		expect(f.booksFinished).toBe(2);
		expect(f.finishedPages).toBe(600);
		expect(f.books.map((b) => b.reread)).toEqual([true, false]);
		expect(f.topAuthor).toEqual({ name: 'Frank Herbert', books: 2 });
		expect(f.readerType.id).toBe('fresh-start');
	});

	it('estimated finish dates are left out and counted', () => {
		const real = book();
		const guess = book({ finished_on_estimated: true, rating: 'up' });
		const missing = book({ finished_on_estimated: undefined });
		const f = build(input([real, guess, missing]));
		expect(f.booksFinished).toBe(2);
		expect(f.estimatedLeftOut).toBe(1);
		expect(f.favorite).toBeNull();
		expect(f.books.some((b) => b.id === guess.id)).toBe(false);
	});

	it('cutoff excludes later finishes and logs', () => {
		const early = book({ finished_on: '2026-12-22' });
		const late = book({ finished_on: '2026-12-23' });
		const days = [day(early.id, '2026-12-22', 10), day(late.id, '2026-12-23', 99)];
		const f = build(input([early, late], days), '2026-12-22');
		expect(f.books.map((b) => b.id)).toEqual([early.id]);
		expect(f.loggedPages).toBe(10);
		expect(f.daysLogged).toBe(1);
		expect(f.cutoff).toBe('2026-12-22');
	});

	it('cutoff is kept inside the year', () => {
		expect(clampCutoff(2026, '2027-03-01')).toBe('2026-12-31');
		expect(clampCutoff(2026, '2025-03-01')).toBe('2026-01-01');
		expect(clampCutoff(2026, '2026-06-01')).toBe('2026-06-01');
		expect(build(input([]), '2030-01-01').cutoff).toBe('2026-12-31');
	});

	it('logDates add log days that daily progress lacks', () => {
		const f = buildYearFacts(
			{ ...input([]), logDates: ['2026-05-01', '2026-05-02', '2025-05-03'] },
			2026,
			'2026-12-22'
		);
		expect(f.daysLogged).toBe(2);
		expect(f.longestStreak?.days).toBe(2);
		expect(f.busiestDay).toBeNull();
	});

	it('busiest month: ties broken by logged pages', () => {
		const a = book({ finished_on: '2026-03-03' });
		const b = book({ finished_on: '2026-03-04' });
		const c = book({ finished_on: '2026-07-03' });
		const d = book({ finished_on: '2026-07-04' });
		const days = [day(a.id, '2026-03-01', 50), day(c.id, '2026-07-01', 120)];
		const f = build(input([a, b, c, d], days));
		expect(f.busiestMonth).toEqual({
			month: 7,
			booksFinished: 2,
			finishedPages: 600,
			loggedPages: 120
		});
	});

	it('top author needs 2+ books, matched ignoring case; top tag counts finished books', () => {
		const books = [
			book({ author: 'Matt Dinniman', tags: ['litrpg', 'fantasy'] }),
			book({ author: 'matt dinniman', tags: ['fantasy'] }),
			book({ author: 'Other', tags: ['fantasy', 'fantasy'] }),
			book({ author: 'Matt Dinniman', status: 'reading', finished_on: null, tags: ['x'] })
		];
		const f = build(input(books));
		expect(f.topAuthor).toEqual({ name: 'Matt Dinniman', books: 2 });
		expect(f.topTag).toEqual({ tag: 'fantasy', books: 3 });
		const solo = build(input([book({ author: 'A' }), book({ author: 'B' })]));
		expect(solo.topAuthor).toBeNull();
		expect(solo.topTag).toBeNull();
	});

	it('didNotLand is the most recent ☹️ book', () => {
		const f = build(
			input([
				book({ rating: 'down', finished_on: '2026-02-01', title: 'Older' }),
				book({ rating: 'down', finished_on: '2026-08-01', title: 'Newer' })
			])
		);
		expect(f.didNotLand?.title).toBe('Newer');
	});

	it('pages of 0 or missing count as without pages', () => {
		const f = build(input([book({ total_pages: 0 }), book({ total_pages: null }), book()]));
		expect(f.booksWithoutPages).toBe(2);
		expect(f.finishedPages).toBe(300);
	});

	it('busiestDay is null when no logged day has pages', () => {
		const b = book();
		const f = build(input([b], [day(b.id, '2026-03-02', null), day(b.id, '2026-03-03', 0)]));
		expect(f.daysLogged).toBe(2);
		expect(f.busiestDay).toBeNull();
	});

	it('is the same shape as the contract example', () => {
		const f = build(input([book()]));
		expect(Object.keys(f).sort()).toEqual(Object.keys(exampleFacts).sort());
		expect(Object.keys(f.books[0]).sort()).toEqual(Object.keys(exampleFacts.books[0]).sort());
		expect(CARD_IDS).toContain('coverWall');
	});

	describe('time-zone safety', () => {
		afterEach(() => {
			vi.unstubAllEnvs();
		});

		it('uses local dates as given in any time zone', () => {
			const b = book({ started_on: '2026-12-31', finished_on: '2026-12-31' });
			const days = [day(b.id, '2026-12-31', 10), day(b.id, '2026-01-01', 5)];
			for (const tz of ['Pacific/Kiritimati', 'America/Los_Angeles', 'UTC', 'Pacific/Pago_Pago']) {
				vi.stubEnv('TZ', tz);
				const f = buildYearFacts(input([b], days), 2026, '2026-12-31');
				expect(f.books[0].finishedOn).toBe('2026-12-31');
				expect(f.months[11].booksFinished).toBe(1);
				expect(f.months[0].loggedPages).toBe(5);
				expect(f.months[11].loggedPages).toBe(10);
				expect(f.longestStreak?.from).toBe('2026-01-01');
			}
		});

		it('never calls toISOString on a local date', () => {
			const spy = vi.spyOn(Date.prototype, 'toISOString');
			const b = book({ started_on: '2026-03-01', finished_on: '2026-03-05', rating: 'up' });
			build(input([b], [day(b.id, '2026-03-01', 10), day(b.id, '2026-03-02', 10)]));
			expect(spy).not.toHaveBeenCalled();
			spy.mockRestore();
		});
	});
});

describe('helpers', () => {
	it('longestRun gives dates and matches streaks()', () => {
		const dates = [
			'2026-01-05',
			'2026-01-01',
			'2026-01-02',
			'2026-01-03',
			'2026-01-02',
			'2026-01-06'
		];
		expect(longestRun(dates)).toEqual({ days: 3, from: '2026-01-01', to: '2026-01-03' });
		expect(longestRun(dates)?.days).toBe(streaks(dates, '2026-12-31').longest);
		expect(longestRun([])).toBeNull();
		// Across a month and leap-day boundary.
		expect(longestRun(['2028-02-28', '2028-02-29', '2028-03-01'])?.days).toBe(3);
	});

	it('daysTaken: inclusive, null without a real start', () => {
		const b = book({ started_on: '2026-03-01', finished_on: '2026-03-01' });
		expect(daysTaken(b, false)).toBeNull();
		expect(daysTaken(b, true)).toBe(1);
		expect(daysTaken(book({ started_on: '2026-03-01', finished_on: '2026-03-03' }), false)).toBe(3);
		expect(
			daysTaken(book({ started_on: '2026-03-05', finished_on: '2026-03-01' }), false)
		).toBeNull();
		expect(daysTaken(book({ finished_on: null }), true)).toBeNull();
	});

	it('pickFavorite: tie on days goes to the most recent', () => {
		const f = build(
			input([
				book({ rating: 'up', started_on: '2026-01-01', finished_on: '2026-01-03', title: 'A' }),
				book({ rating: 'up', started_on: '2026-05-01', finished_on: '2026-05-03', title: 'B' })
			])
		);
		expect(pickFavorite(f.books)?.title).toBe('B');
		expect(pickFavorite([])).toBeNull();
	});
});

describe('reader types', () => {
	const facts = (books: YearBook[], days: YearDay[] = []) => build(input(books, days));
	const many = (n: number, p: (i: number) => Partial<YearBook>) =>
		Array.from({ length: n }, (_, i) => book(p(i)));

	it('has about 10 types with unique ids', () => {
		expect(READER_TYPES.length).toBeGreaterThanOrEqual(10);
		expect(new Set(READER_TYPES.map((t) => t.id)).size).toBe(READER_TYPES.length);
	});

	it('series binger', () => {
		const f = facts([
			...many(3, () => ({ author: 'Matt Dinniman' })),
			...many(4, (i) => ({ author: `X${i}` }))
		]);
		expect(f.readerType).toEqual({ id: 'series-binger', name: 'The Series Binger' });
	});

	it('rereader', () => {
		const f = facts(many(5, (i) => ({ reread_of: i < 2 ? 'orig' : null })));
		expect(f.readerType.id).toBe('rereader');
	});

	it('marathoner', () => {
		const b = book();
		const days = Array.from({ length: 30 }, (_, i) => day(b.id, addDays('2026-04-01', i), 5));
		expect(facts([b, ...many(2, () => ({}))], days).readerType.id).toBe('marathoner');
	});

	it('sprinter', () => {
		const f = facts(
			many(4, (i) => ({
				started_on: `2026-0${i + 1}-01`,
				finished_on: `2026-0${i + 1}-05`
			}))
		);
		expect(f.readerType.id).toBe('sprinter');
	});

	it('tome tamer', () => {
		const f = facts(
			many(3, (i) => ({
				total_pages: 600,
				started_on: `2026-0${i + 1}-01`,
				finished_on: `2026-0${i + 1}-28`
			}))
		);
		expect(f.readerType.id).toBe('tome-tamer');
	});

	it('burst reader', () => {
		const f = facts([
			...many(3, () => ({ started_on: '2026-08-01', finished_on: '2026-08-20' })),
			book({ started_on: '2026-02-01', finished_on: '2026-02-20' })
		]);
		expect(f.readerType.id).toBe('burst-reader');
	});

	it('explorer', () => {
		const f = facts(
			many(6, (i) => ({
				started_on: `2026-0${i + 1}-01`,
				finished_on: `2026-0${i + 1}-25`
			}))
		);
		expect(f.readerType.id).toBe('explorer');
	});

	it('steady reader', () => {
		const f = facts(
			many(9, (i) => ({
				author: `A${i % 5}`,
				started_on: `2026-0${i + 1}-01`,
				finished_on: `2026-0${i + 1}-25`
			}))
		);
		expect(f.readerType.id).toBe('steady');
	});

	it('page turner is the fallback', () => {
		const f = facts(
			many(4, (i) => ({
				author: i % 2 ? 'A' : 'B',
				started_on: `2026-0${i + 1}-01`,
				finished_on: `2026-0${i + 1}-25`
			}))
		);
		expect(f.readerType.id).toBe('page-turner');
		expect(readerTypeId(f)).toBe('page-turner');
	});
});

describe('recapCutoff', () => {
	it('past years use the whole year; future years have none', () => {
		expect(recapCutoff(2025, '2026-12-22')).toBe('2025-12-31');
		expect(recapCutoff(2027, '2026-12-22')).toBeNull();
	});

	it('the current year stops at the admin cutoff, or today before it', () => {
		expect(recapCutoff(2026, '2026-12-28')).toBe('2026-12-22');
		expect(recapCutoff(2026, '2026-12-22')).toBe('2026-12-22');
		expect(recapCutoff(2026, '2026-06-03')).toBe('2026-06-03');
		expect(recapCutoff(2026, '2026-12-31', 11, 30)).toBe('2026-11-30');
		// A day past the month's end is the last day of the month.
		expect(recapCutoff(2026, '2026-12-31', 2, 31)).toBe('2026-02-28');
		expect(recapCutoff(2028, '2028-12-31', 2, 31)).toBe('2028-02-29');
	});
});

describe('savedFacts', () => {
	const facts = build(input([book()]));
	it('uses a ready recap of the same year', () => {
		expect(savedFacts({ status: 'ready', facts }, 2026)).toBe(facts);
	});
	it('ignores anything else', () => {
		expect(savedFacts(null, 2026)).toBeNull();
		expect(savedFacts({ status: 'building', facts }, 2026)).toBeNull();
		expect(savedFacts({ status: 'ready', facts }, 2025)).toBeNull();
		expect(savedFacts({ status: 'ready', facts: { ...facts, version: 2 } }, 2026)).toBeNull();
		expect(savedFacts({ status: 'ready', facts: { ...facts, months: [] } }, 2026)).toBeNull();
		expect(savedFacts({ status: 'ready', facts: 'nope' }, 2026)).toBeNull();
	});
});

describe('bannerYear', () => {
	it('offers this year from the cutoff to Dec 31', () => {
		expect(bannerYear('2026-12-21')).toBeNull();
		expect(bannerYear('2026-12-22')).toBe(2026);
		expect(bannerYear('2026-12-31')).toBe(2026);
	});
	it('offers last year through January', () => {
		expect(bannerYear('2027-01-01')).toBe(2026);
		expect(bannerYear('2027-01-31')).toBe(2026);
		expect(bannerYear('2027-02-01')).toBeNull();
	});
	it('follows the admin cutoff', () => {
		expect(bannerYear('2026-12-10', 12, 10)).toBe(2026);
		expect(bannerYear('2026-11-30', 11, 31)).toBe(2026);
		expect(bannerYear('2026-06-01')).toBeNull();
	});
});

describe('finishedSinceRecap', () => {
	const today = '2026-12-29';
	const cutoff = '2026-12-22';

	it('counts books finished after the cutoff, newest first', () => {
		const books = [
			book({ title: 'A', finished_on: '2026-12-23' }),
			book({ title: 'B', finished_on: '2026-12-28' }),
			book({ title: 'Before', finished_on: '2026-12-10' })
		];
		expect(finishedSinceRecap(books, 2026, cutoff, today)).toEqual({
			count: 2,
			titles: ['B', 'A'],
			past: false
		});
	});

	it('leaves out the cutoff day itself and counts Dec 31', () => {
		const books = [
			book({ title: 'On cutoff', finished_on: '2026-12-22' }),
			book({ title: 'Last day', finished_on: '2026-12-31' }),
			book({ title: 'Next year', finished_on: '2027-01-01' })
		];
		expect(finishedSinceRecap(books, 2026, cutoff, '2026-12-31')).toEqual({
			count: 1,
			titles: ['Last day'],
			past: false
		});
	});

	it('skips estimated dates, unfinished books and other years', () => {
		const books = [
			book({ finished_on: '2026-12-24', finished_on_estimated: true }),
			book({ status: 'reading', finished_on: null }),
			book({ status: 'abandoned', finished_on: '2026-12-24' }),
			book({ finished_on: '2025-12-24' })
		];
		expect(finishedSinceRecap(books, 2026, cutoff, today)).toBeNull();
	});

	it('is null with nothing after the cutoff', () => {
		expect(
			finishedSinceRecap([book({ finished_on: '2026-12-01' })], 2026, cutoff, today)
		).toBeNull();
	});

	it('is null for future years and before the cutoff has passed', () => {
		const books = [book({ finished_on: '2025-12-28' }), book({ finished_on: '2026-12-23' })];
		expect(finishedSinceRecap(books, 2027, '2027-12-22', today)).toBeNull();
		expect(finishedSinceRecap(books, 2026, cutoff, '2026-12-22')).toBeNull();
		expect(finishedSinceRecap(books, 2026, null, today)).toBeNull();
	});

	it('keeps past years for good, as "After your recap" (Mark, Dec 30)', () => {
		const books = [
			book({ title: 'Late', finished_on: '2025-12-28' }),
			book({ title: 'Next year', finished_on: '2026-01-02' })
		];
		const past = finishedSinceRecap(books, 2025, '2025-12-22', '2026-03-01');
		expect(past).toEqual({ count: 1, titles: ['Late'], past: true });
		expect(sinceRecapText(past!).line).toBe('After your recap: 1 more book finished');
	});

	it('says one book or several, with at most 3 titles', () => {
		expect(sinceRecapText({ count: 1, titles: ['A'] })).toEqual({
			line: 'Since your recap: 1 more book finished',
			titles: 'A'
		});
		expect(sinceRecapText({ count: 5, titles: ['A', 'B', 'C', 'D', 'E'] })).toEqual({
			line: 'Since your recap: 5 more books finished',
			titles: 'A, B, C and 2 more'
		});
	});
});
