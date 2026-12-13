/**
 * Goal and status math from the build spec, section 4.
 * Pure functions on plain data so they can be unit tested.
 * Dates are local calendar dates as 'YYYY-MM-DD' strings.
 */

export type ISODate = string;

export interface BookGoal {
	start_percent: number;
	started_on: ISODate;
	goal_type: 'date' | 'pace' | null;
	goal_date: ISODate | null;
	goal_pace: number | null;
	due_date: ISODate | null;
}

/** One row of reading.daily_progress for a single book. */
export interface DayProgress {
	logged_on: ISODate;
	percent: number;
	delta: number;
}

export type GoalStatus = 'ahead' | 'on-track' | 'behind';

/** ±3 percentage points counts as on track. */
export const STATUS_TOLERANCE = 3;
/** Warn when the library due date is this many days away or fewer. */
export const DUE_WARNING_DAYS = 3;

const DAY_MS = 86_400_000;

function toUTC(d: ISODate): number {
	const [y, m, day] = d.split('-').map(Number);
	return Date.UTC(y, m - 1, day);
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: ISODate, b: ISODate): number {
	return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

export function addDays(d: ISODate, n: number): ISODate {
	return new Date(toUTC(d) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Today's date in the device's time zone (not UTC). */
export function localToday(now: Date = new Date()): ISODate {
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, '0');
	const d = String(now.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

/** Latest percent: the highest value on the most recent logged day, or start_percent. */
export function currentPercent(book: Pick<BookGoal, 'start_percent'>, days: DayProgress[]): number {
	if (days.length === 0) return book.start_percent;
	const latest = days.reduce((a, b) => (b.logged_on > a.logged_on ? b : a));
	return latest.percent;
}

/** Percent at the start of `day`: the last logged value before it, or start_percent. */
export function percentBefore(
	book: Pick<BookGoal, 'start_percent'>,
	days: DayProgress[],
	day: ISODate
): number {
	const earlier = days.filter((d) => d.logged_on < day);
	return currentPercent(book, earlier);
}

/**
 * Where the goal says you should be at the start of today. Null without a goal.
 * A date goal's days run from started_on through goal_date, both included:
 * you can still read on the goal date.
 */
export function expectedPercent(book: BookGoal, today: ISODate): number | null {
	const start = book.start_percent;
	const elapsed = Math.max(daysBetween(book.started_on, today), 0);

	if (book.goal_type === 'date' && book.goal_date) {
		const total = daysBetween(book.started_on, book.goal_date) + 1;
		if (total <= 0) return 100;
		return Math.min(start + ((100 - start) * elapsed) / total, 100);
	}
	if (book.goal_type === 'pace' && book.goal_pace) {
		return Math.min(start + book.goal_pace * elapsed, 100);
	}
	return null;
}

export function goalStatus(current: number, expected: number | null): GoalStatus | null {
	if (expected === null) return null;
	const gap = current - expected;
	if (gap > STATUS_TOLERANCE) return 'ahead';
	if (gap < -STATUS_TOLERANCE) return 'behind';
	return 'on-track';
}

/**
 * "Need X%/day to finish by goal_date", reading through the goal date.
 * `countToday`: today is still ahead of you (nothing logged yet today), so it
 * counts as a reading day; once you've logged today, the days left start
 * tomorrow. Null without a date goal.
 */
export function requiredPace(
	current: number,
	goalDate: ISODate | null,
	today: ISODate,
	countToday = true
): number | null {
	if (!goalDate) return null;
	const days = daysBetween(today, goalDate) + (countToday ? 1 : 0);
	return Math.max(100 - current, 0) / Math.max(days, 1);
}

/**
 * Average % per day over the last 7 logged days, falling back to all-time.
 * Null when there's no positive pace to project from.
 */
export function averagePace(days: DayProgress[]): number | null {
	if (days.length === 0) return null;
	const sorted = [...days].sort((a, b) => a.logged_on.localeCompare(b.logged_on));
	const mean = (xs: DayProgress[]) => xs.reduce((s, d) => s + d.delta, 0) / xs.length;

	const recent = mean(sorted.slice(-7));
	if (recent > 0) return recent;
	const all = mean(sorted);
	return all > 0 ? all : null;
}

/**
 * When you'd finish at `pace` %/day. `countToday`: nothing logged yet today, so
 * today's reading still counts (finish = today after one day's reading).
 */
export function estimatedFinish(
	current: number,
	pace: number | null,
	today: ISODate,
	countToday = false
): ISODate | null {
	if (current >= 100) return today;
	if (!pace || pace <= 0) return null;
	return addDays(today, Math.ceil((100 - current) / pace) - (countToday ? 1 : 0));
}

export interface TodayTarget {
	/** Percent to reach by the end of today (capped at 100). */
	target: number;
	/** Where today started: the last value logged before today. */
	startOfDay: number;
	/** Where you are now (today's log, or startOfDay if none yet). */
	current: number;
	/** Percentage points still to go today (0 once reached). */
	remaining: number;
	reached: boolean;
	loggedToday: boolean;
}

/**
 * Today's target: start of day + the day's pace. The pace is the goal pace,
 * or for a date goal the required pace as of the start of the day, so the
 * target doesn't move as you log. Null without a goal or once the book is done.
 */
export function todayTarget(
	book: BookGoal,
	days: DayProgress[],
	today: ISODate
): TodayTarget | null {
	const startOfDay = percentBefore(book, days, today);
	if (startOfDay >= 100) return null;

	let pace: number | null = null;
	if (book.goal_type === 'pace') pace = book.goal_pace;
	else if (book.goal_type === 'date') pace = requiredPace(startOfDay, book.goal_date, today);
	if (pace === null) return null;

	const todayRow = days.find((d) => d.logged_on === today);
	const current = todayRow?.percent ?? startOfDay;
	// Round to one decimal so "21%" and the stored percent compare cleanly.
	const target = Math.min(Math.round((startOfDay + pace) * 10) / 10, 100);
	const remaining = Math.max(Math.round((target - current) * 10) / 10, 0);
	return {
		target,
		startOfDay,
		current,
		remaining,
		reached: remaining === 0,
		loggedToday: !!todayRow
	};
}

/**
 * Today's indicator: green if today's target is reached, red if not,
 * null if nothing has been logged today or there's no goal.
 */
export function todayIndicator(
	book: BookGoal,
	days: DayProgress[],
	today: ISODate
): 'green' | 'red' | null {
	const t = todayTarget(book, days, today);
	if (!t || !t.loggedToday) return null;
	return t.reached ? 'green' : 'red';
}

/** Warn if the due date is within 3 days (or past), or the estimate lands after it. */
export function dueWarning(
	dueDate: ISODate | null,
	estFinish: ISODate | null,
	today: ISODate
): boolean {
	if (!dueDate) return false;
	if (daysBetween(today, dueDate) <= DUE_WARNING_DAYS) return true;
	return estFinish !== null && estFinish > dueDate;
}

/** Everything a home-screen card needs, computed in one place. */
export function summarize(book: BookGoal, days: DayProgress[], today: ISODate) {
	const current = currentPercent(book, days);
	// Scheduled to start later: no targets or status yet; the date goal's pace is
	// the plan from the start date.
	if (book.started_on > today && days.length === 0) {
		return {
			current,
			expected: null,
			status: null,
			requiredPace:
				book.goal_type === 'date' ? requiredPace(current, book.goal_date, book.started_on) : null,
			averagePace: null,
			estFinish: null,
			today: null,
			todayTarget: null,
			dueWarning: dueWarning(book.due_date, null, today),
			startsIn: daysBetween(today, book.started_on) as number | null
		};
	}
	const expected = expectedPercent(book, today);
	const pace = averagePace(days);
	const loggedToday = days.some((d) => d.logged_on === today);
	const estFinish = estimatedFinish(current, pace, today, !loggedToday);
	return {
		current,
		expected,
		status: goalStatus(current, expected),
		requiredPace:
			book.goal_type === 'date' ? requiredPace(current, book.goal_date, today, !loggedToday) : null,
		averagePace: pace,
		estFinish,
		today: todayIndicator(book, days, today),
		todayTarget: todayTarget(book, days, today),
		dueWarning: dueWarning(book.due_date, estFinish, today),
		startsIn: null as number | null
	};
}

/** Page number → stored percent (2 decimals, like the database column), capped at 100. */
export function pageToPercent(page: number, totalPages: number): number {
	if (!(totalPages > 0)) return 0;
	return Math.min(Math.round((page / totalPages) * 10000) / 100, 100);
}

/** Stored percent → nearest page number, for showing where a pages-tracked book is. */
export function percentToPage(percent: number, totalPages: number): number {
	return Math.round((percent / 100) * totalPages);
}
