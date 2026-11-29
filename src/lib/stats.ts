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
	pages: number;
	daysLogged: number;
	avgPagesPerDay: number;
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
	const m = new Map<string, { pages: number; dates: Set<string>; finished: number }>();
	const get = (k: string) => {
		let g = m.get(k);
		if (!g) m.set(k, (g = { pages: 0, dates: new Set(), finished: 0 }));
		return g;
	};
	for (const d of days) {
		const g = get(key(d.logged_on));
		g.pages += d.pages ?? 0;
		g.dates.add(d.logged_on);
	}
	for (const b of books)
		if (b.status === 'finished' && b.finished_on) get(key(b.finished_on)).finished++;

	return [...m]
		.map(([period, g]) => {
			const pages = Math.round(g.pages);
			return {
				period,
				booksFinished: g.finished,
				pages,
				daysLogged: g.dates.size,
				avgPagesPerDay: g.dates.size ? pages / g.dates.size : 0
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
				// Without logs (an imported book) the start date is a guess, so don't claim a duration.
				daysTaken: b.finished_on && ds.length ? span : null,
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
