import { describe, expect, it } from 'vitest';
import { monthKeys, monthsBefore, readerPace, type PaceBook, type PaceDay } from './pace.ts';

const TODAY = '2026-12-22';
const finished = (
	id: string,
	finished_on: string,
	pages: number | null,
	estimated = false
): PaceBook => ({
	id,
	status: 'finished',
	total_pages: pages,
	finished_on,
	finished_on_estimated: estimated
});
const day = (book_id: string, logged_on: string, pages: number | null): PaceDay => ({
	book_id,
	logged_on,
	pages
});

describe('monthsBefore and monthKeys', () => {
	it('goes back calendar months, clamping the day', () => {
		expect(monthsBefore('2026-12-22', 6)).toBe('2026-06-22');
		expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28');
		expect(monthsBefore('2026-03-15', 6)).toBe('2025-09-15');
	});
	it('lists months oldest first, ending this month', () => {
		expect(monthKeys('2026-02-10', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
	});
});

describe('readerPace', () => {
	it('uses logged pages per logged day when 3+ books were logged in 6 months', () => {
		const days = [
			day('a', '2026-12-01', 30),
			day('a', '2026-12-02', 50.4),
			day('b', '2026-12-02', 10),
			day('c', '2026-12-10', 23.6),
			// Outside the window, and a book without a page count: ignored.
			day('d', '2026-06-01', 500),
			day('e', '2026-12-11', null)
		];
		expect(readerPace([], days, TODAY)).toEqual({
			pagesPerDay: 38, // 114 pages over 3 days
			source: 'logs',
			basis: 'from 3 books logged in Good Pages'
		});
	});

	it('falls back to the finish rate with 5+ real-dated finishes', () => {
		const books = [
			finished('1', '2026-07-01', 300),
			finished('2', '2026-08-01', 400),
			finished('3', '2026-09-01', 200),
			finished('4', '2026-10-01', null),
			finished('5', '2026-12-20', 650),
			// Estimated or too old: left out.
			finished('6', '2026-11-01', 900, true),
			finished('7', '2026-01-01', 900)
		];
		const days = [day('1', '2026-07-01', 20), day('2', '2026-08-01', 20)]; // only 2 books logged
		// 1550 pages over 2026-06-22..2026-12-22 (184 days) = 8.4 → 8.
		expect(readerPace(books, days, TODAY)).toEqual({
			pagesPerDay: 8,
			source: 'finishes',
			basis: 'from 5 books finished since June'
		});
	});

	it('is null without enough of either', () => {
		const books = [1, 2, 3, 4].map((i) => finished(String(i), '2026-10-01', 300));
		books.push(finished('5', '2026-10-02', 300, true));
		expect(readerPace(books, [day('1', '2026-10-01', 40)], TODAY)).toBeNull();
		expect(readerPace([], [], TODAY)).toBeNull();
	});

	it('skips a source that comes out at zero pages a day', () => {
		const days = [day('a', '2026-12-01', 0), day('b', '2026-12-01', 0), day('c', '2026-12-01', 0)];
		expect(readerPace([], days, TODAY)).toBeNull();
	});
});
