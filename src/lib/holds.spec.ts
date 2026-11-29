import { describe, expect, it } from 'vitest';
import {
	expectedFromWeeks,
	holdLabel,
	sortUpNext,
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

describe('sortUpNext', () => {
	it('puts ready holds first, waiting holds by expected date, then the rest by date added', () => {
		const sorted = sortUpNext([
			book({ id: 'want-old', created_at: '2026-10-01T00:00:00Z' }),
			book({ id: 'wait-late', hold_status: 'waiting', hold_expected_on: '2027-01-20' }),
			book({ id: 'wait-unknown', hold_status: 'waiting' }),
			book({ id: 'ready', hold_status: 'ready' }),
			book({ id: 'wait-soon', hold_status: 'waiting', hold_expected_on: '2026-12-05' }),
			book({ id: 'want-new', created_at: '2026-11-20T00:00:00Z' })
		]);
		expect(sorted.map((b) => b.id)).toEqual([
			'ready',
			'wait-soon',
			'wait-late',
			'wait-unknown',
			'want-old',
			'want-new'
		]);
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
			goal_date: '2026-12-19',
			goal_pace: null,
			due_date: '2026-12-20',
			hold_status: null,
			hold_placed_on: null,
			hold_expected_on: null,
			hold_position: null
		});
	});

	it('gives a non-library book no due date', () => {
		expect(startReadingDefaults(book({}), today).due_date).toBeNull();
	});

	it('keeps the goal before a shorter loan ends', () => {
		const d = startReadingDefaults(book({ hold_status: 'ready' }), today, 14);
		expect(d.goal_date).toBe('2026-12-12');
		expect(d.due_date).toBe('2026-12-13');
	});
});
