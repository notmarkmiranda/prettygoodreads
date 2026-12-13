import { describe, expect, it } from 'vitest';
import {
	addDays,
	averagePace,
	currentPercent,
	daysBetween,
	dueWarning,
	estimatedFinish,
	expectedPercent,
	goalStatus,
	localToday,
	requiredPace,
	summarize,
	todayIndicator,
	todayTarget,
	pageToPercent,
	percentToPage,
	type BookGoal,
	type DayProgress
} from './progress';

const dateGoal: BookGoal = {
	start_percent: 0,
	started_on: '2026-11-01',
	goal_type: 'date',
	goal_date: '2026-11-20', // 20-day goal: Nov 1 through Nov 20
	goal_pace: null,
	due_date: null
};

const paceGoal: BookGoal = { ...dateGoal, goal_type: 'pace', goal_date: null, goal_pace: 4 };
const noGoal: BookGoal = { ...dateGoal, goal_type: null, goal_date: null };

describe('dates', () => {
	it('counts days across month boundaries', () => {
		expect(daysBetween('2026-10-30', '2026-11-02')).toBe(3);
		expect(addDays('2026-11-01', 20)).toBe('2026-11-21');
	});

	it('uses the local calendar date, not UTC', () => {
		// 9pm on Nov 28 local time is still Nov 28, even if UTC has rolled over.
		expect(localToday(new Date(2026, 10, 28, 21, 0))).toBe('2026-11-28');
	});
});

describe('expectedPercent', () => {
	it('is linear for a date goal', () => {
		expect(expectedPercent(dateGoal, '2026-11-11')).toBe(50);
	});

	it('accounts for a non-zero start', () => {
		const book = { ...dateGoal, start_percent: 20 };
		expect(expectedPercent(book, '2026-11-11')).toBe(60);
	});

	it('caps at 100 past the goal date', () => {
		expect(expectedPercent(dateGoal, '2026-12-15')).toBe(100);
	});

	it('uses goal_pace for a pace goal', () => {
		expect(expectedPercent(paceGoal, '2026-11-06')).toBe(20);
		expect(expectedPercent(paceGoal, '2027-01-01')).toBe(100);
	});

	it('is null with no goal', () => {
		expect(expectedPercent(noGoal, '2026-11-06')).toBeNull();
	});
});

describe('goalStatus (±3 tolerance)', () => {
	it.each([
		[54, 50, 'ahead'],
		[53, 50, 'on-track'],
		[47, 50, 'on-track'],
		[46, 50, 'behind']
	] as const)('current %d vs expected %d is %s', (current, expected, status) => {
		expect(goalStatus(current, expected)).toBe(status);
	});

	it('is null without a goal', () => {
		expect(goalStatus(40, null)).toBeNull();
	});
});

describe('requiredPace', () => {
	it('spreads the remainder over the days left', () => {
		// Nov 11 through Nov 20: 10 reading days, today included.
		expect(requiredPace(50, '2026-11-20', '2026-11-11')).toBe(5);
		// Already logged today: 9 days left, from tomorrow.
		expect(requiredPace(55, '2026-11-20', '2026-11-11', false)).toBe(5);
	});

	it('counts the goal date as a reading day', () => {
		// Dec 12 at 90%, goal Dec 13: today and tomorrow → 5%/day, not 10.
		expect(requiredPace(90, '2026-12-13', '2026-12-12')).toBe(5);
	});

	it('uses at least one day on or past the goal date', () => {
		expect(requiredPace(80, '2026-11-21', '2026-11-21')).toBe(20);
		expect(requiredPace(80, '2026-11-21', '2026-11-25')).toBe(20);
	});
});

describe('averagePace and estimatedFinish', () => {
	const days: DayProgress[] = Array.from({ length: 10 }, (_, i) => ({
		logged_on: addDays('2026-11-01', i),
		percent: (i + 1) * (i < 3 ? 1 : 5),
		delta: i < 3 ? 1 : 5
	}));

	it('averages the last 7 logged days', () => {
		expect(averagePace(days)).toBe(5);
	});

	it('falls back to all-time when the last 7 days show no progress', () => {
		const stalled = [
			{ logged_on: '2026-11-01', percent: 30, delta: 30 },
			...Array.from({ length: 7 }, (_, i) => ({
				logged_on: addDays('2026-11-02', i),
				percent: 30,
				delta: 0
			}))
		];
		expect(averagePace(stalled)).toBeCloseTo(30 / 8);
	});

	it('projects the finish date', () => {
		expect(estimatedFinish(60, 5, '2026-11-10')).toBe('2026-11-18');
		expect(estimatedFinish(61, 5, '2026-11-10')).toBe('2026-11-18');
		expect(estimatedFinish(60, null, '2026-11-10')).toBeNull();
	});

	it('counts today when nothing is logged yet today', () => {
		// 90% at ~5.3%/day: ~95% today, 100% tomorrow.
		expect(estimatedFinish(90, 37 / 7, '2026-12-12', true)).toBe('2026-12-13');
		expect(estimatedFinish(90, 10, '2026-12-12', true)).toBe('2026-12-12');
		expect(estimatedFinish(90, 37 / 7, '2026-12-12')).toBe('2026-12-14');
	});
});

describe('todayIndicator', () => {
	const days: DayProgress[] = [
		{ logged_on: '2026-11-10', percent: 45, delta: 45 },
		{ logged_on: '2026-11-11', percent: 50, delta: 5 }
	];

	it('is green when today’s gain meets the start-of-day required pace', () => {
		// Start of Nov 11: 45%, 10 days left → need 5.5%/day; gained 5 → red.
		expect(todayIndicator(dateGoal, days, '2026-11-11')).toBe('red');
		const better = [days[0], { logged_on: '2026-11-11', percent: 51, delta: 6 }];
		expect(todayIndicator(dateGoal, better, '2026-11-11')).toBe('green');
	});

	it('compares against goal_pace for a pace goal', () => {
		expect(todayIndicator(paceGoal, days, '2026-11-11')).toBe('green');
	});

	it('is null when nothing is logged today', () => {
		expect(todayIndicator(dateGoal, days, '2026-11-12')).toBeNull();
	});
});

describe('dueWarning', () => {
	it('warns within 3 days of the due date', () => {
		expect(dueWarning('2026-11-14', null, '2026-11-11')).toBe(true);
		expect(dueWarning('2026-11-15', null, '2026-11-11')).toBe(false);
	});

	it('warns when the estimate lands after the due date', () => {
		expect(dueWarning('2026-11-20', '2026-11-22', '2026-11-11')).toBe(true);
		expect(dueWarning('2026-11-20', '2026-11-19', '2026-11-11')).toBe(false);
	});

	it('never warns without a due date', () => {
		expect(dueWarning(null, '2027-01-01', '2026-11-11')).toBe(false);
	});
});

describe('summarize', () => {
	it('builds a card for a 20-day goal book', () => {
		const days: DayProgress[] = [{ logged_on: '2026-11-11', percent: 55, delta: 55 }];
		const s = summarize({ ...dateGoal, due_date: '2026-11-22' }, days, '2026-11-11');
		expect(currentPercent(dateGoal, days)).toBe(55);
		expect(s.status).toBe('ahead');
		expect(s.requiredPace).toBe(5); // 45% left over Nov 12–20
		expect(s.dueWarning).toBe(false);
	});
});

describe('summarize: the Flawless Consulting screenshot', () => {
	// Started Nov 25, finish by Dec 13; 90% at the end of Dec 11; today is Dec 12.
	const book: BookGoal = { ...dateGoal, started_on: '2026-11-25', goal_date: '2026-12-13' };
	const pct = [10, 13, 16, 20, 28, 33, 40, 46, 49, 53, 60, 64, 70, 72, 80, 87, 90];
	const days: DayProgress[] = pct.map((p, i) => ({
		logged_on: addDays('2026-11-25', i),
		percent: p,
		delta: p - (pct[i - 1] ?? 0)
	}));
	const s = summarize(book, days, '2026-12-12');

	it('needs 5%/day over today and the 13th', () => {
		expect(s.requiredPace).toBe(5);
		expect(s.todayTarget?.target).toBe(95);
	});

	it('estimates finishing on the 13th and is on track', () => {
		expect(s.estFinish).toBe('2026-12-13');
		expect(s.status).toBe('on-track');
	});
});

describe('summarize: scheduled to start later', () => {
	const later: BookGoal = { ...dateGoal, started_on: '2026-12-20', goal_date: '2027-01-08' };

	it('has no targets or status until the start date, and plans the pace from it', () => {
		const s = summarize(later, [], '2026-12-13');
		expect(s.startsIn).toBe(7);
		expect(s.status).toBeNull();
		expect(s.todayTarget).toBeNull();
		expect(s.estFinish).toBeNull();
		expect(s.requiredPace).toBe(5); // 20 days, Dec 20 through Jan 8
	});

	it('is a normal book from the start date on', () => {
		const s = summarize(later, [], '2026-12-20');
		expect(s.startsIn).toBeNull();
		expect(s.todayTarget?.target).toBe(5);
	});
});

describe('todayTarget', () => {
	// The screenshot case: pace goal 5%/day, started the day at 16%, logged 20%.
	const flawless: BookGoal = { ...paceGoal, goal_pace: 5, started_on: '2026-11-25' };
	const days: DayProgress[] = [
		{ logged_on: '2026-11-25', percent: 10, delta: 10 },
		{ logged_on: '2026-11-26', percent: 13, delta: 3 },
		{ logged_on: '2026-11-27', percent: 16, delta: 3 },
		{ logged_on: '2026-11-28', percent: 20, delta: 4 }
	];

	it('is start of day plus the goal pace', () => {
		expect(todayTarget(flawless, days, '2026-11-28')).toMatchObject({
			target: 21,
			startOfDay: 16,
			current: 20,
			remaining: 1,
			reached: false,
			loggedToday: true
		});
	});

	it('shows the target before anything is logged today', () => {
		expect(todayTarget(flawless, days, '2026-11-29')).toMatchObject({
			target: 25,
			current: 20,
			remaining: 5,
			loggedToday: false
		});
	});

	it('uses the start-of-day required pace for a date goal', () => {
		// Start of Nov 11: 45%, 10 days left → 5.5%/day → 50.5%.
		const d = [{ logged_on: '2026-11-10', percent: 45, delta: 45 }];
		expect(todayTarget(dateGoal, d, '2026-11-11')?.target).toBe(50.5);
	});

	it('is reached at or above the target, and capped at 100', () => {
		const hit = [...days.slice(0, 3), { logged_on: '2026-11-28', percent: 21, delta: 5 }];
		expect(todayTarget(flawless, hit, '2026-11-28')?.reached).toBe(true);
		const nearEnd = [{ logged_on: '2026-11-27', percent: 98, delta: 98 }];
		expect(todayTarget(flawless, nearEnd, '2026-11-28')?.target).toBe(100);
	});

	it('is null with no goal or a finished book', () => {
		expect(todayTarget(noGoal, days, '2026-11-28')).toBeNull();
		expect(
			todayTarget(flawless, [{ logged_on: '2026-11-27', percent: 100, delta: 100 }], '2026-11-28')
		).toBeNull();
	});
});

describe('page conversion', () => {
	it('converts a page to a 2-decimal percent', () => {
		expect(pageToPercent(142, 352)).toBe(40.34);
		expect(pageToPercent(352, 352)).toBe(100);
		expect(pageToPercent(0, 352)).toBe(0);
	});

	it('caps at 100 and survives a missing page count', () => {
		expect(pageToPercent(400, 352)).toBe(100);
		expect(pageToPercent(10, 0)).toBe(0);
	});

	it('round-trips back to the same page', () => {
		for (const page of [1, 70, 142, 351]) {
			expect(percentToPage(pageToPercent(page, 352), 352)).toBe(page);
		}
	});
});
