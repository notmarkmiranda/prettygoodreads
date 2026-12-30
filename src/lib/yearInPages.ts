/**
 * "Your Year in Pages": the facts for one year's recap (contract C1).
 *
 * Pure: books and logs in, YearFacts out, no I/O, so the app and the MCP
 * server compute the same numbers. Dates are local calendar dates
 * ('YYYY-MM-DD' strings) compared as strings; nothing here converts a local
 * date through toISOString().
 *
 * Rules:
 * - A book counts in a year by its finish date (status finished), only up to
 *   the cutoff, and not when the finish date is an estimate (counted in
 *   estimatedLeftOut instead). Each reread copy is its own row and counts.
 * - Logged pages are the exact `pages` of reading.daily_progress in the year up
 *   to the cutoff, summed and rounded once per total.
 */
import { daysBetween, type ISODate } from './progress.ts';
import { bestDay, type StatsDay } from './stats.ts';
import { streaks } from './challenges.ts';
import type { Rating } from './ratings.ts';
import {
	YEAR_FACTS_VERSION,
	type FactBook,
	type MonthFacts,
	type YearFacts
} from './contracts/yearFacts.ts';

/** The reading.books columns a recap needs. */
export interface YearBook {
	id: string;
	title: string;
	author: string | null;
	cover_url: string | null;
	total_pages: number | null;
	status: string;
	started_on: ISODate;
	finished_on: ISODate | null;
	rating: Rating | null;
	tags: string[];
	reread_of: string | null;
	/** The finish date is a guess (Goodreads import without "Date Read"). Missing = false. */
	finished_on_estimated?: boolean | null;
}

/** A reading.daily_progress row (data.ts ProgressRow fits). */
export type YearDay = Pick<StatsDay, 'book_id' | 'logged_on' | 'pages'>;

export interface YearInput {
	/** Every book (any year): only finished ones in the year are counted. */
	books: YearBook[];
	/**
	 * Every daily progress row, any year: a book's logs outside the year still
	 * show its start date is real.
	 */
	days: YearDay[];
	/** settings.display_name. */
	displayName: string | null;
	/** Extra dates with a log (reading.logs.logged_on); daily progress already has them. */
	logDates?: ISODate[];
}

/** The cutoff a year's recap counts up to: the given date, kept inside the year. */
export function clampCutoff(year: number, cutoff: ISODate): ISODate {
	const first = `${year}-01-01`;
	const last = `${year}-12-31`;
	return cutoff < first ? first : cutoff > last ? last : cutoff;
}

/**
 * Days from start to finish, both included (like Stats' per-book days).
 * Null when the start isn't real: a book with no logs whose start date is the
 * finish date (or later) is an import, where the start is a stand-in.
 */
export function daysTaken(b: YearBook, hasLogs: boolean): number | null {
	if (!b.finished_on) return null;
	if (!hasLogs && b.started_on >= b.finished_on) return null;
	const span = daysBetween(b.started_on, b.finished_on) + 1;
	return span > 0 ? span : null;
}

/** Longest run of consecutive dates (any order, duplicates fine); the earliest on a tie. */
export function longestRun(dates: ISODate[]): { days: number; from: ISODate; to: ISODate } | null {
	const sorted = [...new Set(dates)].sort();
	let best: { days: number; from: ISODate; to: ISODate } | null = null;
	let from = sorted[0];
	let prev: ISODate | null = null;
	let run = 0;
	for (const d of sorted) {
		if (prev && daysBetween(prev, d) === 1) run++;
		else {
			run = 1;
			from = d;
		}
		if (!best || run > best.days) best = { days: run, from, to: d };
		prev = d;
	}
	return best;
}

const byRecent = (a: FactBook, b: FactBook) =>
	b.finishedOn.localeCompare(a.finishedOn) || a.title.localeCompare(b.title);

function toFactBook(b: YearBook, hasLogs: boolean): FactBook {
	return {
		id: b.id,
		title: b.title,
		author: b.author?.trim() || null,
		pages: b.total_pages && b.total_pages > 0 ? b.total_pages : null,
		coverUrl: b.cover_url || null,
		finishedOn: b.finished_on!,
		rating: b.rating ?? null,
		daysTaken: daysTaken(b, hasLogs),
		reread: !!b.reread_of
	};
}

/** Most-counted key; ties go to the most recent finish, then A to Z. */
function topBy(
	books: FactBook[],
	keys: (b: FactBook) => string[]
): { name: string; books: number } | null {
	const m = new Map<string, { name: string; books: number; latest: ISODate }>();
	for (const b of books) {
		for (const raw of new Set(keys(b))) {
			const k = raw.toLocaleLowerCase();
			const g = m.get(k);
			if (g) {
				g.books++;
				if (b.finishedOn > g.latest) g.latest = b.finishedOn;
			} else m.set(k, { name: raw, books: 1, latest: b.finishedOn });
		}
	}
	let best: { name: string; books: number; latest: ISODate } | null = null;
	for (const g of m.values()) {
		if (
			!best ||
			g.books > best.books ||
			(g.books === best.books &&
				(g.latest > best.latest || (g.latest === best.latest && g.name < best.name)))
		)
			best = g;
	}
	return best && { name: best.name, books: best.books };
}

/** The 😀 book finished fastest (real starts only; most recent on a tie), else the most recent 😀. */
export function pickFavorite(books: FactBook[]): FactBook | null {
	const liked = books.filter((b) => b.rating === 'up').sort(byRecent);
	const timed = liked.filter((b) => b.daysTaken !== null);
	if (timed.length) return timed.reduce((a, b) => (b.daysTaken! < a.daysTaken! ? b : a));
	return liked[0] ?? null;
}

export function buildYearFacts(input: YearInput, year: number, cutoff: ISODate): YearFacts {
	const end = clampCutoff(year, cutoff);
	const start = `${year}-01-01`;
	const inYear = (d: ISODate | null | undefined): d is ISODate => !!d && d >= start && d <= end;

	const hasLogs = new Set(input.days.map((d) => d.book_id));

	// Finished books in the year, minus estimated finish dates.
	let estimatedLeftOut = 0;
	const books: FactBook[] = [];
	for (const b of input.books) {
		if (b.status !== 'finished' || !inYear(b.finished_on)) continue;
		if (b.finished_on_estimated) {
			estimatedLeftOut++;
			continue;
		}
		books.push(toFactBook(b, hasLogs.has(b.id)));
	}
	books.sort(byRecent);

	// Logs in the year: exact pages, rounded once per total.
	const days = input.days.filter((d) => inYear(d.logged_on));
	const logDates = [
		...days.map((d) => d.logged_on),
		...(input.logDates ?? []).filter((d) => inYear(d))
	];
	const monthLogged = Array<number>(12).fill(0);
	let logged = 0;
	for (const d of days) {
		const p = d.pages ?? 0;
		logged += p;
		monthLogged[Number(d.logged_on.slice(5, 7)) - 1] += p;
	}

	const months: MonthFacts[] = monthLogged.map((pages, i) => ({
		month: i + 1,
		booksFinished: 0,
		finishedPages: 0,
		loggedPages: Math.round(pages)
	}));
	for (const b of books) {
		const m = months[Number(b.finishedOn.slice(5, 7)) - 1];
		m.booksFinished++;
		m.finishedPages += b.pages ?? 0;
	}

	let busiestMonth: MonthFacts | null = null;
	for (const m of months) {
		if (m.booksFinished === 0) continue;
		if (
			!busiestMonth ||
			m.booksFinished > busiestMonth.booksFinished ||
			(m.booksFinished === busiestMonth.booksFinished && m.loggedPages > busiestMonth.loggedPages)
		)
			busiestMonth = m;
	}

	const run = longestRun(logDates);
	// Same count as the streak on Home; longestRun adds the dates.
	const longestStreak = run && { ...run, days: streaks(logDates, end).longest };
	const best = bestDay(days.map((d) => ({ ...d, percent: 0, delta: 0 })));

	const facts: Omit<YearFacts, 'readerType'> = {
		version: YEAR_FACTS_VERSION,
		year,
		cutoff: end,
		displayName: input.displayName?.trim() || null,
		booksFinished: books.length,
		finishedPages: books.reduce((s, b) => s + (b.pages ?? 0), 0),
		booksWithoutPages: books.filter((b) => b.pages === null).length,
		estimatedLeftOut,
		loggedPages: Math.round(logged),
		daysLogged: new Set(logDates).size,
		months,
		busiestMonth: busiestMonth && { ...busiestMonth },
		longestStreak,
		// A busiest day of 0 pages (percent-only books) says nothing: none.
		busiestDay: best && best.pages > 0 ? best : null,
		favorite: pickFavorite(books),
		topAuthor: (() => {
			const t = topBy(books, (b) => (b.author ? [b.author] : []));
			return t && t.books >= 2 ? t : null;
		})(),
		topTag: (() => {
			const tagsById = new Map(input.books.map((b) => [b.id, b.tags ?? []]));
			const t = topBy(books, (b) => (tagsById.get(b.id) ?? []).filter(Boolean));
			return t && { tag: t.name, books: t.books };
		})(),
		didNotLand: books.find((b) => b.rating === 'down') ?? null,
		books
	};
	return { ...facts, readerType: readerType(facts) };
}

/**
 * Reader types (step 1: chosen by rules, the AI may only describe them). The
 * first rule that matches wins, so the rarer, more telling types come first.
 */
export const READER_TYPES = [
	{ id: 'devourer', name: 'The Devourer', rule: '50 or more books finished' },
	{
		id: 'series-binger',
		name: 'The Series Binger',
		rule: '3+ books by one author, and at least a third of the year'
	},
	{
		id: 'rereader',
		name: 'The Comfort Rereader',
		rule: '2+ rereads, and at least a fifth of the year'
	},
	{ id: 'marathoner', name: 'The Marathoner', rule: 'a logging streak of 30 days or more' },
	{
		id: 'sprinter',
		name: 'The Sprinter',
		rule: '3+ timed books, median 7 days or fewer start to finish'
	},
	{
		id: 'tome-tamer',
		name: 'The Tome Tamer',
		rule: '3+ books with page counts averaging 450 pages or more'
	},
	{
		id: 'burst-reader',
		name: 'The Burst Reader',
		rule: '4+ books, half or more finished in one month'
	},
	{
		id: 'explorer',
		name: 'The Explorer',
		rule: '6+ books, nearly every one by a different author'
	},
	{ id: 'steady', name: 'The Steady Reader', rule: 'a finish in 8 or more months' },
	{ id: 'fresh-start', name: 'The Fresh Start', rule: '2 books or fewer' },
	{ id: 'page-turner', name: 'The Page Turner', rule: 'everyone else' }
] as const;

export type ReaderTypeId = (typeof READER_TYPES)[number]['id'];

function median(xs: number[]): number {
	const s = [...xs].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function readerTypeId(f: Omit<YearFacts, 'readerType'>): ReaderTypeId {
	const n = f.booksFinished;
	if (n >= 50) return 'devourer';
	if (f.topAuthor && f.topAuthor.books >= 3 && f.topAuthor.books * 3 >= n) return 'series-binger';
	const rereads = f.books.filter((b) => b.reread).length;
	if (rereads >= 2 && rereads * 5 >= n) return 'rereader';
	if (f.longestStreak && f.longestStreak.days >= 30) return 'marathoner';
	const timed = f.books.flatMap((b) => (b.daysTaken === null ? [] : [b.daysTaken]));
	if (timed.length >= 3 && median(timed) <= 7) return 'sprinter';
	const paged = f.books.flatMap((b) => (b.pages === null ? [] : [b.pages]));
	if (paged.length >= 3 && paged.reduce((s, p) => s + p, 0) / paged.length >= 450)
		return 'tome-tamer';
	if (n >= 4 && f.busiestMonth && f.busiestMonth.booksFinished * 2 >= n) return 'burst-reader';
	const authors = new Set(f.books.map((b) => b.author?.toLocaleLowerCase() ?? `?${b.id}`));
	if (n >= 6 && authors.size >= n * 0.9) return 'explorer';
	if (f.months.filter((m) => m.booksFinished > 0).length >= 8) return 'steady';
	if (n <= 2) return 'fresh-start';
	return 'page-turner';
}

export function readerType(f: Omit<YearFacts, 'readerType'>): { id: string; name: string } {
	const id = readerTypeId(f);
	const t = READER_TYPES.find((r) => r.id === id)!;
	return { id: t.id, name: t.name };
}

/**
 * The last date a year's recap counts. Past years: the whole year. The current
 * year: the admin's recap cutoff (app_settings, Dec 22 by default), or today
 * while that's still ahead. Future years: null (nothing to show).
 */
export function recapCutoff(
	year: number,
	today: ISODate,
	cutoffMonth = 12,
	cutoffDay = 22
): ISODate | null {
	const thisYear = Number(today.slice(0, 4));
	if (year > thisYear) return null;
	if (year < thisYear) return `${year}-12-31`;
	const m = Math.min(Math.max(Math.trunc(cutoffMonth) || 12, 1), 12);
	const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
	const d = Math.min(Math.max(Math.trunc(cutoffDay) || 1, 1), lastDay);
	const cutoff = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
	return cutoff < today ? cutoff : today;
}

/**
 * A saved recap's frozen facts (reading.year_recaps.facts), if they're a
 * ready recap of this year in the current contract version. Anything else is
 * ignored and the facts are computed instead.
 */
export function savedFacts(
	row: { status?: unknown; facts?: unknown } | null | undefined,
	year: number
): YearFacts | null {
	if (!row || row.status !== 'ready') return null;
	const f = row.facts as Partial<YearFacts> | null;
	if (
		!f ||
		typeof f !== 'object' ||
		f.version !== YEAR_FACTS_VERSION ||
		f.year !== year ||
		!Array.isArray(f.months) ||
		f.months.length !== 12 ||
		!Array.isArray(f.books) ||
		typeof f.booksFinished !== 'number' ||
		!f.readerType
	)
		return null;
	return f as YearFacts;
}

/**
 * Which year's recap the Home banner offers, if any: the current year from its
 * cutoff to Dec 31, and last year through January. Null the rest of the year.
 */
export function bannerYear(today: ISODate, cutoffMonth = 12, cutoffDay = 22): number | null {
	const year = Number(today.slice(0, 4));
	const m = Math.min(Math.max(Math.trunc(cutoffMonth) || 12, 1), 12);
	const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
	const d = Math.min(Math.max(Math.trunc(cutoffDay) || 1, 1), lastDay);
	const cutoff = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
	if (today >= cutoff) return year;
	if (today.slice(5, 7) === '01') return year - 1;
	return null;
}

/** Books finished after a year's recap cutoff, newest first (not part of the frozen facts). */
export interface SinceRecap {
	count: number;
	titles: string[];
	/** The year is over: "After your recap" instead of "Since your recap". */
	past?: boolean;
}

/**
 * Books finished after the recap cutoff and by Dec 31 of the same year, so the
 * frozen recap still feels live ("Since your recap: 2 more books finished").
 * For the current year once its cutoff has passed, and for past years for good
 * (Mark, Dec 30: the year's page always accounts for the whole year). Estimated
 * finish dates are left out, as in the recap. Null when there's nothing to say.
 */
export function finishedSinceRecap(
	books: Pick<YearBook, 'title' | 'status' | 'finished_on' | 'finished_on_estimated'>[],
	year: number,
	cutoff: ISODate | null,
	today: ISODate
): SinceRecap | null {
	const thisYear = Number(today.slice(0, 4));
	if (!cutoff || year > thisYear || (year === thisYear && today <= cutoff)) return null;
	const end = `${year}-12-31`;
	const after = books
		.filter(
			(b) =>
				b.status === 'finished' &&
				!b.finished_on_estimated &&
				!!b.finished_on &&
				b.finished_on > cutoff &&
				b.finished_on <= end
		)
		.sort((a, b) =>
			a.finished_on! < b.finished_on! ? 1 : a.finished_on! > b.finished_on! ? -1 : 0
		);
	if (!after.length) return null;
	return { count: after.length, titles: after.map((b) => b.title), past: year < thisYear };
}

/** The line and a muted list of titles (at most 3, then "and N more"). */
export function sinceRecapText(s: SinceRecap): { line: string; titles: string } {
	const books = `${s.count} more ${s.count === 1 ? 'book' : 'books'} finished`;
	const line = s.past ? `After your recap: ${books}` : `Since your recap: ${books}`;
	const shown = s.titles.slice(0, 3);
	const rest = s.titles.length - shown.length;
	return { line, titles: shown.join(', ') + (rest > 0 ? ` and ${rest} more` : '') };
}
