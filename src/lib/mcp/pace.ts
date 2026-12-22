/**
 * The reader's usual pace (contract C2 ReaderPace), for "about 2 weeks at your
 * pace" on a pick. Never a reason to pick a book.
 *
 * Rule, over the last 6 calendar months (from the same day 6 months ago through
 * today):
 * 1. Logs: when at least 3 different books have logged progress with a page
 *    count in the window, pages per day = logged pages ÷ distinct logged days
 *    (the same "avg pages/day" Stats shows: exact pages summed, rounded once).
 * 2. Finishes: otherwise, when at least 5 books were finished on real dates in
 *    the window (estimated Goodreads dates left out), pages per day = the page
 *    counts of those finishes ÷ the calendar days in the window.
 * 3. Otherwise null.
 * The result is a whole number of pages, at least 1.
 */
import type { ReaderPace } from '../contracts/mcp.ts';
import { daysBetween, type ISODate } from '../progress.ts';

export const PACE_MONTHS = 6;
export const MIN_LOGGED_BOOKS = 3;
export const MIN_FINISHES = 5;

/** The same day `n` months before `date` (clamped to the month's last day). */
export function monthsBefore(date: ISODate, n: number): ISODate {
	const [y, m, d] = date.split('-').map(Number);
	const first = new Date(Date.UTC(y, m - 1 - n, 1));
	const lastDay = new Date(
		Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
	).getUTCDate();
	first.setUTCDate(Math.min(d, lastDay));
	return first.toISOString().slice(0, 10);
}

const monthName = (d: ISODate) =>
	new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(
		new Date(`${d}T00:00:00Z`)
	);

export interface PaceBook {
	id: string;
	status: string;
	total_pages: number | null;
	finished_on: ISODate | null;
	finished_on_estimated: boolean;
}

export interface PaceDay {
	book_id: string;
	logged_on: ISODate;
	pages: number | null;
}

export function readerPace(books: PaceBook[], days: PaceDay[], today: ISODate): ReaderPace | null {
	const since = monthsBefore(today, PACE_MONTHS);
	const inWindow = (d: ISODate | null): d is ISODate => !!d && d >= since && d <= today;

	const logged = days.filter((d) => d.pages !== null && inWindow(d.logged_on));
	const loggedBooks = new Set(logged.map((d) => d.book_id));
	if (loggedBooks.size >= MIN_LOGGED_BOOKS) {
		const pages = logged.reduce((s, d) => s + (d.pages ?? 0), 0);
		const dayCount = new Set(logged.map((d) => d.logged_on)).size;
		const perDay = Math.round(pages / dayCount);
		if (perDay > 0) {
			return {
				pagesPerDay: perDay,
				source: 'logs',
				basis: `from ${loggedBooks.size} books logged in Good Pages`
			};
		}
	}

	const finished = books.filter(
		(b) => b.status === 'finished' && !b.finished_on_estimated && inWindow(b.finished_on)
	);
	if (finished.length >= MIN_FINISHES) {
		const pages = finished.reduce((s, b) => s + (b.total_pages ?? 0), 0);
		const span = daysBetween(since, today) + 1;
		const perDay = Math.round(pages / span);
		if (perDay > 0) {
			return {
				pagesPerDay: perDay,
				source: 'finishes',
				basis: `from ${finished.length} books finished since ${monthName(since)}`
			};
		}
	}
	return null;
}

/** "YYYY-MM" keys for the last `count` months ending with `today`'s month, oldest first. */
export function monthKeys(today: ISODate, count: number): string[] {
	const keys: string[] = [];
	for (let i = count - 1; i >= 0; i--)
		keys.push(monthsBefore(`${today.slice(0, 7)}-01`, i).slice(0, 7));
	return keys;
}
