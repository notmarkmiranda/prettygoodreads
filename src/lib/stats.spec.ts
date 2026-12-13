import { describe, expect, it } from 'vitest';
import { addDays } from './progress';
import {
	bestDay,
	chartMonths,
	chartSeries,
	monthly,
	perBook,
	yearly,
	type StatsBook,
	type StatsDay
} from './stats';

/**
 * Fixture: the real Daily Log history from the old sheet (Sep 3 – Nov 28, 2026).
 * The expected numbers come from the sheet's Summary tab.
 */
const HISTORY: [string, number, number, number[]][] = [
	['Project Hail Mary', 536, 50, [56, 63, 65, 68, 84, 99, 100]],
	['The Soul of Discipline', 336, 42, [50, 50]],
	[
		'Dungeon Crawler Carl, Book 2',
		400,
		0,
		[4, 12, 21, 24, 24, 30, 39, 44, 48, 50, 57, 60, 64, 64, 68, 73, 79, 80, 82, 89, 100]
	],
	[
		'Adult Children of Emotionally Immature Parents',
		203,
		0,
		[10, 15, 19, 30, 37, 47, 60, 69, 71, 75, 80, 92, 94, 100]
	],
	[
		'Dungeon Crawler Carl, Book 3',
		534,
		0,
		[
			9, 14, 18, 22, 29, 34, 37, 42, 45, 50, 55, 55, 60, 68, 70, 72, 72, 72, 77, 79, 82, 84, 87, 89,
			92, 100
		]
	],
	['Spin Selling', 197, 0, [14, 22, 22, 24, 28, 38, 51, 52, 53, 58, 71, 80, 100]],
	['Flawless Consulting', 352, 0, [10, 13, 16, 18]]
];

const books: StatsBook[] = [];
const days: StatsDay[] = [];
let date = '2026-09-03';
HISTORY.forEach(([title, pages, start, ends], i) => {
	const id = `b${i}`;
	const startedOn = date;
	let prev = start;
	let finishedOn: string | null = null;
	for (const p of ends) {
		days.push({
			book_id: id,
			logged_on: date,
			percent: p,
			delta: p - prev,
			pages: ((p - prev) / 100) * pages
		});
		if (p >= 100 && !finishedOn) finishedOn = date;
		prev = p;
		date = addDays(date, 1);
	}
	const status = finishedOn ? 'finished' : i === HISTORY.length - 1 ? 'reading' : 'abandoned';
	books.push({
		id,
		title,
		status,
		start_percent: start,
		started_on: startedOn,
		finished_on: finishedOn
	});
});

describe('stats match the old Summary tab', () => {
	it('monthly', () => {
		const m = Object.fromEntries(monthly(books, days).map((p) => [p.period, p]));
		expect(m['2026-09']).toMatchObject({ booksFinished: 1, pages: 623, daysLogged: 28 });
		expect(m['2026-10']).toMatchObject({ booksFinished: 2, pages: 649, daysLogged: 31 });
		expect(m['2026-11']).toMatchObject({ booksFinished: 2, pages: 421, daysLogged: 28 });
		expect(m['2026-09'].avgPagesPerDay).toBeCloseTo(22.25, 2);
	});

	it('yearly', () => {
		expect(yearly(books, days)[0]).toMatchObject({
			period: '2026',
			booksFinished: 5,
			pages: 1692,
			daysLogged: 87
		});
	});

	it('per book pages and days logged', () => {
		const b = Object.fromEntries(perBook(books, days, '2026-11-29').map((s) => [s.title, s]));
		expect(b['Project Hail Mary']).toMatchObject({ pages: 268, daysLogged: 7, daysTaken: 7 });
		expect(b['The Soul of Discipline']).toMatchObject({
			pages: 27,
			daysLogged: 2,
			daysTaken: null
		});
		expect(b['Dungeon Crawler Carl, Book 2']).toMatchObject({ pages: 400, daysLogged: 21 });
		expect(b['Adult Children of Emotionally Immature Parents']).toMatchObject({
			pages: 203,
			daysLogged: 14
		});
		expect(b['Dungeon Crawler Carl, Book 3']).toMatchObject({ pages: 534, daysLogged: 26 });
		expect(b['Spin Selling']).toMatchObject({ pages: 197, daysLogged: 13 });
		expect(b['Flawless Consulting']).toMatchObject({ pages: 63, daysLogged: 4 });
		expect(b['Spin Selling'].avgPercentPerDay).toBeCloseTo(100 / 13);
	});

	it('counts days so far for books you are reading', () => {
		const reading = {
			id: 'r',
			title: 'Reading',
			status: 'reading' as const,
			start_percent: 0,
			started_on: '2026-11-25',
			finished_on: null
		};
		// Nov 25 → Nov 29, counting both days, like a finished book's span.
		expect(perBook([reading], [], '2026-11-29')[0].daysTaken).toBe(5);
	});

	it('leaves duration and pace blank for books with no logs (imported)', () => {
		const imported = {
			id: 'gr',
			title: 'Imported',
			status: 'finished' as const,
			start_percent: 0,
			started_on: '2025-06-01',
			finished_on: '2025-06-01'
		};
		const [s] = perBook([imported], [], '2026-11-29');
		expect(s).toMatchObject({ daysTaken: null, avgPercentPerDay: null, pages: 0 });
		// Still counts as a finished book in its month.
		expect(monthly([imported], [])[0]).toMatchObject({ period: '2025-06', booksFinished: 1 });
	});

	it('credits finished books without logs to their finish month', () => {
		const base = { status: 'finished' as const, start_percent: 0, finished_on: '2026-10-20' };
		const unlogged = [
			// Goodreads: start date is a stand-in for the finish date.
			{ ...base, id: 'g1', title: 'GR one', started_on: '2026-10-20', total_pages: 300 },
			{ ...base, id: 'g2', title: 'GR two', started_on: '2026-10-20', total_pages: 250 },
			// Added by hand with a real start date.
			{ ...base, id: 'h1', title: 'Hand', started_on: '2026-10-11', total_pages: 200 }
		];
		const [oct] = monthly(unlogged, []);
		expect(oct).toEqual({
			period: '2026-10',
			booksFinished: 3,
			pages: 750, // full page counts
			daysLogged: 0,
			days: 10, // Oct 11 → Oct 20, only the book with a real start date
			avgPagesPerDay: null // no logged sessions, so no average
		});
		// Only Goodreads books (no real start dates): Days is blank, not 0.
		expect(monthly(unlogged.slice(0, 2), [])[0]).toMatchObject({ pages: 550, days: null });
	});

	it('mixes logged and credited books without skewing the average', () => {
		const logged = {
			id: 'l',
			title: 'Logged',
			status: 'finished' as const,
			start_percent: 0,
			started_on: '2026-10-01',
			finished_on: '2026-10-02',
			total_pages: 100
		};
		const credited = {
			id: 'c',
			title: 'Credited',
			status: 'finished' as const,
			start_percent: 0,
			started_on: '2026-10-15',
			finished_on: '2026-10-15',
			total_pages: 400
		};
		const ds = [
			{ book_id: 'l', logged_on: '2026-10-01', percent: 50, delta: 50, pages: 50 },
			{ book_id: 'l', logged_on: '2026-10-02', percent: 100, delta: 50, pages: 50 }
		];
		const [oct] = monthly([logged, credited], ds);
		// The logged book's own page count is not added again.
		expect(oct).toMatchObject({ pages: 500, daysLogged: 2, days: 2 });
		expect(oct.avgPagesPerDay).toBe(50); // logged pages / logged days only
	});

	it('best day', () => {
		// Project Hail Mary, Sep 7: 68% → 84% of 536 pages = 85.76.
		expect(bestDay(days)).toEqual({ date: '2026-09-07', pages: 86 });
	});
});

describe('chartMonths', () => {
	it('starts at the first month with reading (Sep for this history)', () => {
		expect(chartMonths(monthly(books, days), '2026-11-29')).toEqual([
			{ month: 'Sep', pages: 623 },
			{ month: 'Oct', pages: 649 },
			{ month: 'Nov', pages: 421 }
		]);
	});

	it('caps at 12 months and zero-fills gaps', () => {
		const ms = monthly(books, days);
		const bars = chartMonths(ms, '2027-03-10');
		expect(bars.map((b) => b.month)).toEqual([
			'Sep 26',
			'Oct',
			'Nov',
			'Dec',
			'Jan 27',
			'Feb',
			'Mar'
		]);
		expect(bars.at(-1)!.pages).toBe(0);
		expect(chartMonths(ms, '2028-01-10')).toHaveLength(12);
	});

	it('stays unique for histories spanning many years (the Tyler crash)', () => {
		const old = Array.from({ length: 100 }, (_, i) => {
			const d = new Date(Date.UTC(2018, i, 1));
			return {
				period: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
				booksFinished: 1,
				pages: 0,
				daysLogged: 0,
				days: null,
				avgPagesPerDay: null
			};
		});
		const bars = chartMonths(old, '2026-11-29');
		expect(new Set(bars.map((b) => b.month)).size).toBe(bars.length);
		expect(bars.map((b) => b.month)).toEqual([
			'Dec 25',
			'Jan 26',
			'Feb',
			'Mar',
			'Apr',
			'May',
			'Jun',
			'Jul',
			'Aug',
			'Sep',
			'Oct',
			'Nov'
		]);
	});

	it('is empty with no history', () => {
		expect(chartMonths([], '2026-12-15')).toEqual([]);
	});
});

describe('chartSeries', () => {
	const day = (logged_on: string, pages: number) => ({
		book_id: 'b',
		logged_on,
		percent: 0,
		delta: 0,
		pages
	});
	const period = (p: string, pages: number) => ({
		period: p,
		booksFinished: 0,
		pages,
		daysLogged: 0,
		days: null,
		avgPagesPerDay: null
	});

	it('gives the last 7 days, today last, with a per-day average', () => {
		const s = chartSeries(
			'week',
			[day('2026-12-13', 20), day('2026-12-13', 10), day('2026-12-07', 40), day('2026-12-06', 99)],
			[],
			[],
			'2026-12-13'
		);
		expect(s.bars.map((b) => b.key)).toEqual([
			'2026-12-07',
			'2026-12-08',
			'2026-12-09',
			'2026-12-10',
			'2026-12-11',
			'2026-12-12',
			'2026-12-13'
		]);
		expect(s.bars[6]).toMatchObject({ label: 'Sun', name: 'Sun, Dec 13', pages: 30 });
		expect(s.total).toBe(70);
		expect(s.average).toBe(10);
		expect(s.unit).toBe('day');
	});

	it('labels every 7th day of the month view, ending on today', () => {
		const s = chartSeries('month', [], [], [], '2026-12-13');
		expect(s.bars).toHaveLength(30);
		expect(s.bars.filter((b) => b.label).map((b) => b.label)).toEqual([
			'Nov 15',
			'Nov 22',
			'Nov 29',
			'Dec 6',
			'Dec 13'
		]);
	});

	it('gives up to 6 months, starting at your first month', () => {
		const months = [period('2026-09', 600), period('2026-10', 649), period('2026-12', 300)];
		const s = chartSeries('6m', [], months, [], '2026-12-13');
		expect(s.bars.map((b) => [b.label, b.pages])).toEqual([
			['Sep', 600],
			['Oct', 649],
			['Nov', 0],
			['Dec', 300]
		]);
		expect(s.average).toBeCloseTo(1549 / 4);
		const long = chartSeries('6m', [], [period('2025-01', 5)], [], '2026-02-10');
		expect(long.bars.map((b) => b.label)).toEqual([
			"Sep '25",
			'Oct',
			'Nov',
			'Dec',
			"Jan '26",
			'Feb'
		]);
	});

	it('switches All to years past 24 months', () => {
		const months = [period('2018-03', 100), period('2026-12', 50)];
		const years = [period('2018', 100), period('2026', 50)];
		const s = chartSeries('all', [], months, years, '2026-12-13');
		expect(s.unit).toBe('year');
		expect(s.bars).toHaveLength(9);
		expect(s.bars[0]).toMatchObject({ key: '2018', label: "'18", pages: 100 });
		expect(s.bars[1].pages).toBe(0);
	});

	it('keeps months for All up to 24 months, labelling only the years past 12', () => {
		const s = chartSeries('all', [], [period('2025-06', 10)], [], '2026-12-13');
		expect(s.unit).toBe('month');
		expect(s.bars).toHaveLength(19);
		expect(s.bars.filter((b) => b.label).map((b) => b.label)).toEqual(["'25", "'26"]);
		expect(s.bars[0].name).toBe('Jun 2025');
	});

	it('is empty with no data', () => {
		expect(chartSeries('all', [], [], [], '2026-12-13')).toMatchObject({ bars: [], average: null });
	});
});
