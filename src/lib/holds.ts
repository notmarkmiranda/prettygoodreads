/**
 * Up next shelf and library holds.
 *
 * Integration seam: everything here reads only the hold_* fields on a book.
 * Today they're entered by hand; a future OverDrive/Libby sync would write the
 * same fields (status, expected date, queue position, library_title_id) and
 * nothing in the UI or this module needs to change.
 */
import { addDays, daysBetween, type ISODate } from './progress.ts';

export type HoldStatus = 'waiting' | 'ready';

export interface HoldFields {
	hold_status: HoldStatus | null;
	hold_placed_on: ISODate | null;
	hold_expected_on: ISODate | null;
	hold_position: number | null;
	library_title_id: string | null;
}

export interface UpNextBook extends HoldFields {
	id: string;
	title: string;
	created_at: string;
}

/** Default library loan length, used for the due date when a hold is started. */
export const LOAN_DAYS = 21;
/** Default goal: finish a day before the loan is due. */
export const GOAL_DAYS = 20;

export const isHold = (b: HoldFields) => b.hold_status !== null;

export interface RankedBook extends UpNextBook {
	up_next_rank: number | null;
}

const byRank = (a: RankedBook, b: RankedBook) =>
	(a.up_next_rank ?? Infinity) - (b.up_next_rank ?? Infinity) ||
	a.created_at.localeCompare(b.created_at);

/**
 * Split the shelf for display: ready holds pinned on top (only when library
 * holds are turned on), then your numbered priority order.
 */
export function arrangeUpNext<T extends RankedBook>(
	books: T[],
	holdsOn: boolean
): { ready: T[]; queue: T[] } {
	const sorted = [...books].sort(byRank);
	if (!holdsOn) return { ready: [], queue: sorted };
	return {
		ready: sorted.filter((b) => b.hold_status === 'ready'),
		queue: sorted.filter((b) => b.hold_status !== 'ready')
	};
}

/**
 * The database rank that puts `id` at position `k` (1-based) of the numbered
 * queue, for place_up_next. Pinned ready holds may hold ranks in between, so
 * this anchors on the neighbouring queue books rather than using k directly.
 * Returns null when the book is already there.
 */
export function rankForPosition<T extends RankedBook>(
	queue: T[],
	id: string,
	k: number
): number | null {
	const book = queue.find((b) => b.id === id);
	if (!book || book.up_next_rank === null) return null;
	const others = queue.filter((b) => b.id !== id);
	const pos = Math.min(Math.max(Math.round(k), 1), others.length + 1);
	const before = others[pos - 2];
	const after = others[pos - 1];
	// Moving up: take the rank of the book it should sit in front of.
	if (after?.up_next_rank != null && book.up_next_rank > after.up_next_rank)
		return after.up_next_rank;
	// Moving down: take the rank of the book it should sit behind.
	if (before?.up_next_rank != null && book.up_next_rank < before.up_next_rank)
		return before.up_next_rank;
	return null;
}

/** "about 3 weeks", "about 5 days", "any day now". */
export function waitText(expected: ISODate, today: ISODate): string {
	const days = daysBetween(today, expected);
	if (days <= 0) return 'any day now';
	if (days === 1) return 'about 1 day';
	if (days < 14) return `about ${days} days`;
	const weeks = Math.round(days / 7);
	return `about ${weeks} weeks`;
}

/** Short status line for the shelf. */
export function holdLabel(b: HoldFields, today: ISODate, holdsOn = true): string {
	if (!holdsOn) return 'Want to read';
	if (b.hold_status === 'ready') return 'Ready to borrow';
	if (b.hold_status === 'waiting') {
		const parts = ['On hold'];
		if (b.hold_expected_on) parts.push(waitText(b.hold_expected_on, today));
		if (b.hold_position) parts.push(`#${b.hold_position} in line`);
		return parts.join(' · ');
	}
	return 'Want to read';
}

/** Wait in weeks → expected date (manual entry of Libby's "~3 weeks"). */
export function expectedFromWeeks(weeks: number, today: ISODate): ISODate {
	return addDays(today, Math.round(weeks * 7));
}

/**
 * Fields to set when an up-next book starts: started today with a 20-day goal;
 * a library hold also gets a due date 21 days out. Hold fields are cleared,
 * except library_title_id, which stays to match a future synced loan.
 */
export function startReadingDefaults(
	b: HoldFields,
	today: ISODate,
	loanDays = LOAN_DAYS,
	holdsOn = true
) {
	return {
		status: 'reading' as const,
		started_on: today,
		start_percent: 0,
		goal_type: 'date' as const,
		// GOAL_DAYS reading days counting today, finishing at least a day before it's due.
		goal_date: addDays(today, Math.min(GOAL_DAYS - 1, loanDays - 2)),
		goal_pace: null,
		due_date: holdsOn && isHold(b) ? addDays(today, loanDays) : null,
		hold_status: null,
		hold_placed_on: null,
		hold_expected_on: null,
		hold_position: null
	};
}
