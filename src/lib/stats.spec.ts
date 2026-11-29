import { describe, expect, it } from 'vitest';
import { addDays } from './progress';
import {
	bestDay,
	chartMonths,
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

	it('best day', () => {
		// Project Hail Mary, Sep 7: 68% → 84% of 536 pages = 85.76.
		expect(bestDay(days)).toEqual({ date: '2026-09-07', pages: 86 });
	});
});

describe('chartMonths', () => {
	it('gives 12 unique, zero-filled months ending this month', () => {
		const bars = chartMonths(monthly(books, days), '2026-11-29');
		expect(bars).toHaveLength(12);
		expect(new Set(bars.map((b) => b.month)).size).toBe(12);
		expect(bars[0].month).toBe('Dec 25');
		expect(bars.at(-1)).toEqual({ month: 'Nov 26', pages: 421 });
		expect(bars.find((b) => b.month === 'Sep 26')?.pages).toBe(623);
		expect(bars.find((b) => b.month === 'Jan 26')?.pages).toBe(0);
	});

	it('stays unique for histories spanning many years (the Tyler crash)', () => {
		const old = Array.from({ length: 100 }, (_, i) => {
			const d = new Date(Date.UTC(2018, i, 1));
			return {
				period: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
				booksFinished: 1,
				pages: 0,
				daysLogged: 0,
				avgPagesPerDay: 0
			};
		});
		const bars = chartMonths(old, '2026-11-29');
		expect(new Set(bars.map((b) => b.month)).size).toBe(bars.length);
	});

	it('uses plain month names within a single calendar year', () => {
		const bars = chartMonths([], '2026-12-15');
		expect(bars[0].month).toBe('Jan');
		expect(bars.at(-1)!.month).toBe('Dec');
	});
});
