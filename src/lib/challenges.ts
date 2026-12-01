/**
 * Reading challenges: progress is worked out from books and logs, never stored.
 * Every read counts: a reread is its own book row (books.reread_of), so it has
 * its own finish date and pages.
 */
import { daysBetween, type ISODate } from './progress.ts';
import { recommenderKey } from './library.ts';

export type ChallengeKind = 'books' | 'pages' | 'checklist';

/**
 * Prompt checklists are paused while their design is rethought: they can't be
 * created and existing ones are hidden. The tables and logic stay, so turning
 * this back on needs no migration.
 */
export const PROMPTS_ENABLED = false;

export interface Challenge {
	id: string;
	title: string;
	kind: ChallengeKind;
	target: number | null;
	starts_on: ISODate;
	ends_on: ISODate;
	tag: string | null;
	referred_by: string | null;
}

export interface Prompt {
	id: string;
	challenge_id: string;
	position: number;
	text: string;
	rule_min_pages: number | null;
	rule_tag: string | null;
	rule_referred_by: string | null;
	book_id: string | null;
}

export interface ChallengeBook {
	id: string;
	title: string;
	status: string;
	finished_on: ISODate | null;
	total_pages: number | null;
	tags: string[];
	referred_by: string | null;
}

/** A row of daily progress: exact pages read on a day for a book. */
export interface ChallengeDay {
	book_id: string;
	logged_on: ISODate;
	pages: number | null;
}

export type ChallengeState = 'upcoming' | 'active' | 'ended';

export interface PromptResult {
	prompt: Prompt;
	/** The finished book that meets it, if any. */
	book: ChallengeBook | null;
	/** How it was met: you picked the book, or a rule matched it. */
	how: 'picked' | 'rule' | null;
	/** A picked book that isn't finished in the period yet. */
	pending: ChallengeBook | null;
}

export interface ChallengeProgress {
	state: ChallengeState;
	current: number;
	target: number;
	done: boolean;
	/** current − where an even pace would be today; positive = ahead. */
	ahead: number;
	/** current at the end of the period if the pace so far continues. */
	projection: number;
	/** Books counted (books challenges), newest first. */
	books: ChallengeBook[];
	prompts: PromptResult[];
}

const inPeriod = (d: ISODate | null, c: Pick<Challenge, 'starts_on' | 'ends_on'>) =>
	!!d && d >= c.starts_on && d <= c.ends_on;

export function stateOf(c: Challenge, today: ISODate): ChallengeState {
	return today < c.starts_on ? 'upcoming' : today > c.ends_on ? 'ended' : 'active';
}

/** Finished books in the period, matching the challenge's tag and recommender. */
export function booksFor(c: Challenge, books: ChallengeBook[]): ChallengeBook[] {
	return books
		.filter(
			(b) =>
				b.status === 'finished' &&
				inPeriod(b.finished_on, c) &&
				(!c.tag || b.tags.includes(c.tag)) &&
				(!c.referred_by || recommenderKey(b.referred_by) === recommenderKey(c.referred_by))
		)
		.sort((a, b) => b.finished_on!.localeCompare(a.finished_on!));
}

/**
 * Pages read in the period: logged pages, plus the whole page count of
 * finished books that have no logs at all (e.g. imported), on their finish day.
 * `days` must hold every log, so "no logs" is known.
 */
export function pagesFor(c: Challenge, books: ChallengeBook[], days: ChallengeDay[]): number {
	const logged = new Set(days.map((d) => d.book_id));
	let total = 0;
	for (const d of days) if (inPeriod(d.logged_on, c)) total += d.pages ?? 0;
	for (const b of books)
		if (b.status === 'finished' && !logged.has(b.id) && inPeriod(b.finished_on, c))
			total += b.total_pages ?? 0;
	return Math.round(total);
}

function ruleMatches(p: Prompt, b: ChallengeBook): boolean {
	if (p.rule_min_pages && !(b.total_pages && b.total_pages >= p.rule_min_pages)) return false;
	if (p.rule_tag && !b.tags.includes(p.rule_tag)) return false;
	if (p.rule_referred_by && recommenderKey(b.referred_by) !== recommenderKey(p.rule_referred_by))
		return false;
	return !!(p.rule_min_pages || p.rule_tag || p.rule_referred_by);
}

/**
 * Each prompt is met by the book you picked (once it's finished in the period)
 * or, failing that, the earliest finished book in the period its rule matches.
 * A book may meet several prompts.
 */
export function promptResults(
	c: Challenge,
	prompts: Prompt[],
	books: ChallengeBook[]
): PromptResult[] {
	const finished = books
		.filter((b) => b.status === 'finished' && inPeriod(b.finished_on, c))
		.sort((a, b) => a.finished_on!.localeCompare(b.finished_on!));
	const byId = new Map(books.map((b) => [b.id, b]));
	return [...prompts]
		.sort((a, b) => a.position - b.position)
		.map((prompt) => {
			const picked = prompt.book_id ? (byId.get(prompt.book_id) ?? null) : null;
			if (picked && picked.status === 'finished' && inPeriod(picked.finished_on, c))
				return { prompt, book: picked, how: 'picked' as const, pending: null };
			const rule = finished.find((b) => ruleMatches(prompt, b)) ?? null;
			return {
				prompt,
				book: rule,
				how: rule ? ('rule' as const) : null,
				pending: picked && !rule ? picked : null
			};
		});
}

export function progressOf(
	c: Challenge,
	books: ChallengeBook[],
	days: ChallengeDay[],
	prompts: Prompt[],
	today: ISODate
): ChallengeProgress {
	const counted = c.kind === 'books' ? booksFor(c, books) : [];
	const results = c.kind === 'checklist' ? promptResults(c, prompts, books) : [];
	const current =
		c.kind === 'books'
			? counted.length
			: c.kind === 'pages'
				? pagesFor(c, books, days)
				: results.filter((r) => r.book).length;
	const target = c.kind === 'checklist' ? results.length : (c.target ?? 0);

	const total = daysBetween(c.starts_on, c.ends_on) + 1;
	const elapsed = Math.min(Math.max(daysBetween(c.starts_on, today) + 1, 0), total);
	const expected = (target * elapsed) / total;
	return {
		state: stateOf(c, today),
		current,
		target,
		done: target > 0 && current >= target,
		ahead: current - expected,
		projection: elapsed > 0 ? Math.round((current / elapsed) * total) : 0,
		books: counted,
		prompts: results
	};
}

/** "2 ahead", "3 behind", "On track" (within one book or 1% of the target). */
export function paceLabel(c: Challenge, p: ChallengeProgress): string {
	if (p.done) return 'Done';
	if (p.state === 'upcoming') return 'Not started';
	if (p.state === 'ended') return 'Ended';
	const slack = c.kind === 'pages' ? Math.max(1, p.target * 0.01) : 1;
	if (Math.abs(p.ahead) < slack) return 'On track';
	const n = c.kind === 'pages' ? Math.round(Math.abs(p.ahead)) : Math.floor(Math.abs(p.ahead));
	const noun = c.kind === 'pages' ? 'page' : c.kind === 'checklist' ? 'prompt' : 'book';
	const unit = n === 1 ? noun : `${noun}s`;
	return `${n.toLocaleString()} ${unit} ${p.ahead > 0 ? 'ahead' : 'behind'}`;
}

/** Days in a row with a log: the current run (alive if it reached today or yesterday) and the longest. */
export function streaks(logDates: ISODate[], today: ISODate): { current: number; longest: number } {
	const days = [...new Set(logDates)].sort();
	let longest = 0;
	let run = 0;
	let prev: ISODate | null = null;
	for (const d of days) {
		run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1;
		longest = Math.max(longest, run);
		prev = d;
	}
	const last = days.at(-1);
	const alive = !!last && daysBetween(last, today) <= 1 && daysBetween(last, today) >= 0;
	return { current: alive ? run : 0, longest };
}

/** Period presets for the form. */
export function yearPeriod(year: number) {
	return { starts_on: `${year}-01-01`, ends_on: `${year}-12-31` };
}

export function monthPeriod(year: number, month: number) {
	const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const m = String(month).padStart(2, '0');
	return { starts_on: `${year}-${m}-01`, ends_on: `${year}-${m}-${String(last).padStart(2, '0')}` };
}

const monthName = (ym: string) =>
	new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
		new Date(`${ym}-01T00:00:00Z`)
	);

/** "2027", "Dec 2026", or "Jan 5 – Mar 1, 2027". */
export function periodLabel(c: Pick<Challenge, 'starts_on' | 'ends_on'>): string {
	const [sy, sm] = [c.starts_on.slice(0, 4), c.starts_on.slice(5, 7)];
	if (c.starts_on.endsWith('-01-01') && c.ends_on === `${sy}-12-31`) return sy;
	if (c.starts_on.endsWith('-01') && c.ends_on === monthPeriod(+sy, +sm).ends_on)
		return monthName(c.starts_on.slice(0, 7));
	const f = (d: ISODate) =>
		new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
			new Date(`${d}T00:00:00Z`)
		);
	return `${f(c.starts_on)} – ${f(c.ends_on)}, ${c.ends_on.slice(0, 4)}`;
}

/** A title from the settings: "30 books in 2027", "#sci-fi: 5 books in 2027". */
export function defaultTitle(
	c: Pick<Challenge, 'kind' | 'target' | 'starts_on' | 'ends_on' | 'tag' | 'referred_by'>
): string {
	const when = periodLabel(c);
	if (c.kind === 'checklist') return `Reading prompts ${when}`;
	const n = (c.target ?? 0).toLocaleString();
	const what = c.kind === 'pages' ? `${n} pages` : `${n} ${c.target === 1 ? 'book' : 'books'}`;
	const scope = [c.tag && `#${c.tag}`, c.referred_by && `from ${c.referred_by}`]
		.filter(Boolean)
		.join(' ');
	return `${scope ? `${scope}: ` : ''}${what} in ${when}`;
}
