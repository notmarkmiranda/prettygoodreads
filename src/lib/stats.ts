/**
 * Stats from the old sheet's Summary tab (spec section 6.5).
 * Pages are summed exactly and rounded once per total, as the sheet did.
 */
import { daysBetween, type ISODate } from './progress.ts';

export interface StatsBook {
	id: string;
	title: string;
	status: 'reading' | 'finished' | 'abandoned';
	start_percent: number;
	started_on: ISODate;
	finished_on: ISODate | null;
	/** Credited to the finish month when a finished book has no logs. */
	total_pages?: number | null;
}

export interface StatsDay {
	book_id: string;
	logged_on: ISODate;
	percent: number;
	delta: number;
	pages: number | null;
}

export interface PeriodStats {
	period: string; // "2026-11" or "2026"
	booksFinished: number;
	/** Logged pages, plus the full page count of finished books with no logs. */
	pages: number;
	/** Distinct days with a log. */
	daysLogged: number;
	/**
	 * Reading days: logged days plus start-to-finish spans of finished books with
	 * no logs. Null (shown blank) when there's nothing to count, e.g. only
	 * Goodreads books, whose start date is a stand-in for the finish date.
	 */
	days: number | null;
	/** Logged pages per logged day; null without logs (credited books would mislead). */
	avgPagesPerDay: number | null;
}

export interface BookStats {
	id: string;
	title: string;
	status: StatsBook['status'];
	startedOn: ISODate;
	finishedOn: ISODate | null;
	daysTaken: number | null;
	daysLogged: number;
	pages: number;
	/** Null when the book has no logs (e.g. imported from Goodreads). */
	avgPercentPerDay: number | null;
}

function periods(books: StatsBook[], days: StatsDay[], key: (d: ISODate) => string): PeriodStats[] {
	type G = {
		logged: number;
		credited: number;
		dates: Set<string>;
		spanDays: number;
		finished: number;
	};
	const m = new Map<string, G>();
	const get = (k: string) => {
		let g = m.get(k);
		if (!g) m.set(k, (g = { logged: 0, credited: 0, dates: new Set(), spanDays: 0, finished: 0 }));
		return g;
	};
	const hasLogs = new Set(days.map((d) => d.book_id));
	for (const d of days) {
		const g = get(key(d.logged_on));
		g.logged += d.pages ?? 0;
		g.dates.add(d.logged_on);
	}
	for (const b of books) {
		if (b.status !== 'finished' || !b.finished_on) continue;
		const g = get(key(b.finished_on));
		g.finished++;
		if (hasLogs.has(b.id)) continue;
		// No logs (added with just a finish date): credit the whole book to the
		// finish month, and its span only when the start date is a real one.
		g.credited += b.total_pages ?? 0;
		if (b.started_on < b.finished_on) g.spanDays += daysBetween(b.started_on, b.finished_on) + 1;
	}

	return [...m]
		.map(([period, g]) => {
			const logged = Math.round(g.logged);
			const days = g.dates.size + g.spanDays;
			return {
				period,
				booksFinished: g.finished,
				pages: Math.round(g.logged + g.credited),
				daysLogged: g.dates.size,
				days: days || null,
				avgPagesPerDay: g.dates.size ? logged / g.dates.size : null
			};
		})
		.sort((a, b) => b.period.localeCompare(a.period));
}

export const monthly = (books: StatsBook[], days: StatsDay[]) =>
	periods(books, days, (d) => d.slice(0, 7));
export const yearly = (books: StatsBook[], days: StatsDay[]) =>
	periods(books, days, (d) => d.slice(0, 4));

/** Best single day across all books, by pages read. */
export function bestDay(days: StatsDay[]): { date: ISODate; pages: number } | null {
	const m = new Map<string, number>();
	for (const d of days) m.set(d.logged_on, (m.get(d.logged_on) ?? 0) + (d.pages ?? 0));
	let best: { date: ISODate; pages: number } | null = null;
	for (const [date, pages] of m) if (!best || pages > best.pages) best = { date, pages };
	return best && { date: best.date, pages: Math.round(best.pages) };
}

export function perBook(books: StatsBook[], days: StatsDay[], today: ISODate): BookStats[] {
	return books
		.map((b) => {
			const ds = days.filter((d) => d.book_id === b.id);
			const last = ds.reduce<StatsDay | null>(
				(a, d) => (!a || d.logged_on > a.logged_on ? d : a),
				null
			);
			const current = last?.percent ?? b.start_percent;
			const end =
				b.finished_on ?? (b.status === 'reading' ? today : (last?.logged_on ?? b.started_on));
			const span = daysBetween(b.started_on, end) + 1;
			return {
				id: b.id,
				title: b.title,
				status: b.status,
				startedOn: b.started_on,
				finishedOn: b.finished_on,
				// Reading: days from start to today. Finished: start to finish, but not for
				// a book without logs (imported), whose start date is a guess.
				daysTaken: b.status === 'reading' ? span : b.finished_on && ds.length ? span : null,
				daysLogged: new Set(ds.map((d) => d.logged_on)).size,
				pages: Math.round(ds.reduce((s, d) => s + (d.pages ?? 0), 0)),
				avgPercentPerDay: ds.length ? (current - b.start_percent) / ds.length : null
			};
		})
		.sort((a, b) => b.startedOn.localeCompare(a.startedOn));
}

/**
 * Bars for the monthly chart: up to the last 12 months ending at `today`, starting
 * no earlier than your first month with any reading, zero-filled, oldest first.
 * Labels are unique (the chart rejects duplicates) and short: "Mar", with the
 * year added on the first bar and on January when the range spans two years.
 */
export function chartMonths(
	months: PeriodStats[],
	today: ISODate,
	count = 12
): { month: string; pages: number }[] {
	const pages = new Map(months.map((m) => [m.period, m.pages]));
	const [y, m] = today.split('-').map(Number);
	if (months.length === 0) return [];
	const first = months.map((p) => p.period).sort()[0];
	const keys: string[] = [];
	for (let i = count - 1; i >= 0; i--) {
		const d = new Date(Date.UTC(y, m - 1 - i, 1));
		const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
		if (key >= first) keys.push(key);
	}
	if (keys.length === 0) return [];
	const spansYears = keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4);
	const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
	// Short labels so 12 bars fit a phone: the year only where it changes (first
	// bar and January). Month names never repeat within 12 months, so labels stay unique.
	return keys.map((k, i) => {
		const label = fmt.format(new Date(`${k}-01T00:00:00Z`));
		const showYear = spansYears && (i === 0 || k.endsWith('-01'));
		return { month: showYear ? `${label} ${k.slice(2, 4)}` : label, pages: pages.get(k) ?? 0 };
	});
}
