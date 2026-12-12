import { describe, expect, it } from 'vitest';
import {
	expectedFromWeeks,
	holdLabel,
	arrangeUpNext,
	rankForPosition,
	startReadingDefaults,
	waitText,
	type UpNextBook
} from './holds';

const today = '2026-11-29';
const book = (over: Partial<UpNextBook>): UpNextBook => ({
	id: 'x',
	title: 'x',
	created_at: '2026-11-01T00:00:00Z',
	hold_status: null,
	hold_placed_on: null,
	hold_expected_on: null,
	hold_position: null,
	library_title_id: null,
	...over
});

const ranked = (id: string, rank: number, over: Partial<UpNextBook> = {}) => ({
	...book({ id, title: id, ...over }),
	up_next_rank: rank
});

describe('arrangeUpNext', () => {
	const shelf = [
		ranked('C', 3),
		ranked('R', 2, { hold_status: 'ready' }),
		ranked('A', 1),
		ranked('W', 4, { hold_status: 'waiting' })
	];

	it('pins ready holds above the numbered queue when holds are on', () => {
		const { ready, queue } = arrangeUpNext(shelf, true);
		expect(ready.map((b) => b.id)).toEqual(['R']);
		expect(queue.map((b) => b.id)).toEqual(['A', 'C', 'W']);
	});

	it('is one plain ordered list when holds are off', () => {
		const { ready, queue } = arrangeUpNext(shelf, false);
		expect(ready).toEqual([]);
		expect(queue.map((b) => b.id)).toEqual(['A', 'R', 'C', 'W']);
	});
});

describe('rankForPosition', () => {
	// Simulates place_up_next so the tests check the resulting order, not just a number.
	function place(books: ReturnType<typeof ranked>[], id: string, target: number) {
		const b = books.find((x) => x.id === id)!;
		const old = b.up_next_rank;
		for (const x of books) {
			if (x.id === id) continue;
			if (target < old && x.up_next_rank >= target && x.up_next_rank < old) x.up_next_rank++;
			if (target > old && x.up_next_rank > old && x.up_next_rank <= target) x.up_next_rank--;
		}
		b.up_next_rank = target;
	}
	function moveTo(books: ReturnType<typeof ranked>[], id: string, k: number, holdsOn = true) {
		const { queue } = arrangeUpNext(books, holdsOn);
		const r = rankForPosition(queue, id, k);
		if (r !== null) place(books, id, r);
		return arrangeUpNext(books, holdsOn).queue.map((b) => b.id);
	}
	const fresh = () => [
		ranked('A', 1),
		ranked('R', 2, { hold_status: 'ready' }),
		ranked('B', 3),
		ranked('C', 4),
		ranked('D', 5)
	];

	it('moves up past a pinned ready hold', () => {
		expect(moveTo(fresh(), 'C', 1)).toEqual(['C', 'A', 'B', 'D']);
	});

	it('moves down past a pinned ready hold', () => {
		expect(moveTo(fresh(), 'A', 3)).toEqual(['B', 'C', 'A', 'D']);
	});

	it('clamps to the bottom and the top', () => {
		expect(moveTo(fresh(), 'A', 99)).toEqual(['B', 'C', 'D', 'A']);
		expect(moveTo(fresh(), 'D', 0)).toEqual(['D', 'A', 'B', 'C']);
	});

	it('returns null when already in place', () => {
		const { queue } = arrangeUpNext(fresh(), true);
		expect(rankForPosition(queue, 'B', 2)).toBeNull();
	});

	it('works the same with holds off', () => {
		expect(moveTo(fresh(), 'D', 2, false)).toEqual(['A', 'D', 'R', 'B', 'C']);
	});
});

describe('labels', () => {
	it('describes waits in days, then weeks', () => {
		expect(waitText('2026-11-29', today)).toBe('any day now');
		expect(waitText('2026-11-30', today)).toBe('about 1 day');
		expect(waitText('2026-12-08', today)).toBe('about 9 days');
		expect(waitText('2026-12-20', today)).toBe('about 3 weeks');
	});

	it('builds the shelf status line', () => {
		expect(holdLabel(book({ hold_status: 'ready' }), today)).toBe('Ready to borrow');
		expect(
			holdLabel(
				book({ hold_status: 'waiting', hold_expected_on: '2026-12-20', hold_position: 3 }),
				today
			)
		).toBe('On hold · about 3 weeks · #3 in line');
		expect(holdLabel(book({ hold_status: 'waiting' }), today)).toBe('On hold');
		expect(holdLabel(book({}), today)).toBe('Want to read');
		expect(holdLabel(book({ hold_status: 'ready' }), today, false)).toBe('Want to read');
	});

	it('turns a wait in weeks into a date', () => {
		expect(expectedFromWeeks(3, today)).toBe('2026-12-20');
	});
});

describe('startReadingDefaults', () => {
	it('gives a library hold a 20-day goal and a 21-day due date, and clears the hold', () => {
		expect(startReadingDefaults(book({ hold_status: 'ready', hold_position: 1 }), today)).toEqual({
			status: 'reading',
			started_on: today,
			start_percent: 0,
			goal_type: 'date',
			goal_date: '2026-12-18', // 20 days counting today
			goal_pace: null,
			due_date: '2026-12-20',
			hold_status: null,
			hold_placed_on: null,
			hold_expected_on: null,
			hold_position: null
		});
	});

	it('adds no due date when library holds are turned off', () => {
		expect(
			startReadingDefaults(book({ hold_status: 'ready' }), today, 21, false).due_date
		).toBeNull();
	});

	it('gives a non-library book no due date', () => {
		expect(startReadingDefaults(book({}), today).due_date).toBeNull();
	});

	it('keeps the goal before a shorter loan ends', () => {
		const d = startReadingDefaults(book({ hold_status: 'ready' }), today, 14);
		expect(d.goal_date).toBe('2026-12-11'); // a day before it's due
		expect(d.due_date).toBe('2026-12-13');
	});
});
