/**
 * Next-book picks: when to ask the agent for a new set, which saved picks to
 * show, and what to report back. Pure functions; the screens and data.ts do
 * the reading and writing. Rules (decided by Mark):
 *
 * - finished: a log reaching 100% asks for a new set right away (the log flow).
 * - weekly: the first app open at least 7 days after the current set, and only
 *   if something changed since it (a finish, a new log, or a reaction to picks).
 * - swap: a set nobody reacted to for `pick_swap_days` is replaced; its
 *   unanswered picks get outcome `swapped`.
 * - ask: only when the reader taps Ask on the Add book screen.
 *
 * Otherwise the current set keeps showing. Add and Skip don't refill a slot:
 * the next set does. With all three answered, the box hides.
 */
import type {
	PickOutcome,
	PickOutcomeReport,
	PickTrigger,
	PicksResponse
} from './contracts/agentApi.ts';
import { daysBetween, localToday, type ISODate } from './progress.ts';

/** A row of reading.agent_picks. */
export interface SavedPick {
	id: string;
	set_id: string;
	position: number;
	trigger: PickTrigger;
	title: string;
	author: string | null;
	total_pages: number | null;
	open_library_id: string | null;
	isbn: string | null;
	cover_url: string | null;
	reason: string;
	pace_note: string | null;
	from_up_next: boolean;
	book_id: string | null;
	trace_id: string;
	agent_version: string;
	/** timestamptz */
	shown_at: string;
	outcome: PickOutcome | null;
	outcome_at: string | null;
	later_status: 'finished' | 'abandoned' | null;
	/** Thumbs on the whole set, stored on each of its rows. */
	set_reaction: 'up' | 'down' | null;
	set_reaction_at: string | null;
	feedback_sent_at: string | null;
}

/** The columns the app writes when it saves a set. */
export type NewPickRow = Pick<
	SavedPick,
	| 'set_id'
	| 'position'
	| 'trigger'
	| 'title'
	| 'author'
	| 'total_pages'
	| 'open_library_id'
	| 'isbn'
	| 'cover_url'
	| 'reason'
	| 'pace_note'
	| 'from_up_next'
	| 'book_id'
	| 'trace_id'
	| 'agent_version'
>;

/** Days after the current set before a weekly refresh can happen. */
export const WEEKLY_DAYS = 7;

/** Every row of the newest set (by shown_at), in position order; empty if none. */
export function currentSet(rows: SavedPick[]): SavedPick[] {
	if (!rows.length) return [];
	const newest = rows.reduce((a, b) => (Date.parse(b.shown_at) > Date.parse(a.shown_at) ? b : a));
	return rows.filter((r) => r.set_id === newest.set_id).sort((a, b) => a.position - b.position);
}

/** Picks with no answer yet, in position order. */
export const openPicks = (set: SavedPick[]): SavedPick[] =>
	set.filter((p) => p.outcome === null).sort((a, b) => a.position - b.position);

/** The reader did something with the set (anything but our own swap). */
export const reacted = (set: SavedPick[]): boolean =>
	set.some((p) => p.outcome !== null && p.outcome !== 'swapped');

/** What happened in the library, for "something changed since the last set". */
export interface ChangeSignals {
	/** created_at of the newest log (timestamptz), or null with no logs. */
	lastLogAt: string | null;
	/** finished_on of the most recently finished book (a local date), or null. */
	lastFinishedOn: ISODate | null;
}

/**
 * Something changed since the set was shown: the reader reacted to it, logged
 * after it, or finished a book on a later day (a same-day finish is a log).
 */
export function changedSince(set: SavedPick[], signals: ChangeSignals): boolean {
	if (!set.length) return true;
	if (reacted(set)) return true;
	const shown = new Date(set[0].shown_at);
	if (signals.lastLogAt && Date.parse(signals.lastLogAt) > shown.getTime()) return true;
	return !!signals.lastFinishedOn && signals.lastFinishedOn > localToday(shown);
}

/** Whole days (device calendar) since the set was shown. */
export const setAgeDays = (set: SavedPick[], now: Date): number =>
	set.length ? daysBetween(localToday(new Date(set[0].shown_at)), localToday(now)) : Infinity;

export interface PickTimings {
	pick_swap_days: number;
	pick_cooldown_days: number;
}

/**
 * On app open: which trigger (if any) should fetch a new set. Null keeps the
 * current set. A reader with no set yet gets one once there's any history to
 * go on (a log or a finished book).
 */
export function triggerOnOpen(
	rows: SavedPick[],
	signals: ChangeSignals,
	timings: Pick<PickTimings, 'pick_swap_days'>,
	now: Date
): 'weekly' | 'swap' | null {
	const set = currentSet(rows);
	if (!set.length) return signals.lastLogAt || signals.lastFinishedOn ? 'weekly' : null;
	const age = setAgeDays(set, now);
	if (age >= WEEKLY_DAYS && changedSince(set, signals)) return 'weekly';
	if (openPicks(set).length && !reacted(set) && age >= timings.pick_swap_days) return 'swap';
	return null;
}

/** Title-and-author key for "the same book" (case, punctuation, subtitle ignored). */
export function pickKey(title: string, author: string | null): string {
	const norm = (s: string) =>
		s
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/^(the|a|an)\s+/, '')
			.replace(/[^a-z0-9]+/g, ' ')
			.trim();
	return `${norm(title.split(/[:(]/)[0])}|${norm(author ?? '')}`;
}

/**
 * Books that mustn't be shown: anything skipped, ever; anything dismissed or
 * swapped within the cool-down. The agent applies the same rules; this keeps a
 * stray repeat off the screen. Rows of `exceptSet` (the set being shown) don't count.
 */
export function suppressedKeys(
	history: SavedPick[],
	now: Date,
	cooldownDays: number,
	exceptSet?: string
): Set<string> {
	const today = localToday(now);
	const out = new Set<string>();
	for (const p of history) {
		if (p.set_id === exceptSet || !p.outcome) continue;
		const recent =
			!!p.outcome_at && daysBetween(localToday(new Date(p.outcome_at)), today) < cooldownDays;
		if (
			p.outcome === 'skipped' ||
			((p.outcome === 'dismissed' || p.outcome === 'swapped') && recent)
		)
			out.add(pickKey(p.title, p.author));
	}
	return out;
}

/** What the picks box shows: the current set's unanswered, unsuppressed picks. */
export function visiblePicks(history: SavedPick[], now: Date, cooldownDays: number): SavedPick[] {
	const set = currentSet(history);
	if (!set.length) return [];
	const hidden = suppressedKeys(history, now, cooldownDays, set[0].set_id);
	return openPicks(set).filter((p) => !hidden.has(pickKey(p.title, p.author)));
}

/** Outcomes the agent hasn't heard about yet (sent with the next request). */
export function unreportedOutcomes(rows: SavedPick[]): SavedPick[] {
	return rows.filter(
		(r) => r.feedback_sent_at === null && (r.outcome || r.later_status || r.set_reaction)
	);
}

export const toReport = (r: SavedPick, outcome = r.outcome): PickOutcomeReport => ({
	traceId: r.trace_id,
	setId: r.set_id,
	position: r.position,
	outcome,
	laterStatus: r.later_status,
	setReaction: r.set_reaction ?? null
});

/**
 * The `outcomes` for a request. For trigger `swap`, the current set's open
 * picks go along as `swapped` (they're marked so once the request succeeds).
 */
export function outcomesFor(trigger: PickTrigger, rows: SavedPick[]): PickOutcomeReport[] {
	const reports = unreportedOutcomes(rows).map((r) => toReport(r));
	if (trigger === 'swap')
		reports.push(...openPicks(currentSet(rows)).map((r) => toReport(r, 'swapped')));
	return reports;
}

/**
 * Rows to insert for a response. `ownBookIds` are the reader's book ids among
 * those the agent named; any other id is dropped, so a bad id can't break the save.
 */
export function rowsFromResponse(
	res: PicksResponse,
	trigger: PickTrigger,
	ownBookIds: Set<string>
): NewPickRow[] {
	return res.picks.map((p) => ({
		set_id: res.setId,
		position: p.position,
		trigger,
		title: p.title.slice(0, 500),
		author: p.author?.slice(0, 300) || null,
		total_pages: p.pages && p.pages > 0 ? Math.round(p.pages) : null,
		open_library_id: p.openLibraryId,
		isbn: p.isbn,
		cover_url: p.coverUrl,
		reason: p.reason.slice(0, 1000),
		pace_note: p.paceNote?.slice(0, 200) || null,
		from_up_next: p.fromUpNext,
		book_id: p.bookId && ownBookIds.has(p.bookId) ? p.bookId : null,
		trace_id: res.traceId,
		agent_version: res.agentVersion
	}));
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown) => v === null || v === undefined || isStr(v);

/**
 * Check the agent's reply has the PicksResponse shape (positions 1..3, unique,
 * text fields present). Throws with a short reason otherwise.
 */
export function parsePicksResponse(json: unknown): PicksResponse {
	const r = json as Partial<PicksResponse> | null;
	const bad = (why: string): never => {
		throw new Error(`The picks service sent an unexpected reply (${why}).`);
	};
	if (!r || r.kind !== 'picks') bad('kind');
	if (!isStr(r!.setId) || !isStr(r!.traceId) || !isStr(r!.agentVersion)) bad('ids');
	if (!Array.isArray(r!.picks) || r!.picks.length > 3) bad('picks');
	const seen = new Set<number>();
	for (const p of r!.picks!) {
		if (![1, 2, 3].includes(p?.position) || seen.has(p.position)) bad('position');
		seen.add(p.position);
		if (!isStr(p.title) || !p.title.trim() || !isStr(p.reason) || !p.reason.trim()) bad('text');
		for (const k of ['author', 'openLibraryId', 'isbn', 'coverUrl', 'paceNote', 'bookId'] as const)
			if (!strOrNull(p[k])) bad(k);
		if (p.pages !== null && p.pages !== undefined && typeof p.pages !== 'number') bad('pages');
	}
	return {
		kind: 'picks',
		setId: r!.setId!,
		traceId: r!.traceId!,
		agentVersion: r!.agentVersion!,
		message: isStr(r!.message) ? r!.message : null,
		picks: r!.picks!.map((p) => ({
			position: p.position,
			title: p.title,
			author: p.author ?? null,
			pages: p.pages ?? null,
			openLibraryId: p.openLibraryId ?? null,
			isbn: p.isbn ?? null,
			coverUrl: p.coverUrl ?? null,
			reason: p.reason,
			paceNote: p.paceNote ?? null,
			fromUpNext: p.fromUpNext === true,
			bookId: p.bookId ?? null
		}))
	};
}
