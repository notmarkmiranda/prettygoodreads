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

/** Order: ready holds, then waiting holds by expected date (unknown last), then the rest by date added. */
export function sortUpNext<T extends UpNextBook>(books: T[]): T[] {
	const rank = (b: T) => (b.hold_status === 'ready' ? 0 : b.hold_status === 'waiting' ? 1 : 2);
	return [...books].sort((a, b) => {
		const r = rank(a) - rank(b);
		if (r !== 0) return r;
		if (rank(a) === 1) {
			const ea = a.hold_expected_on ?? '9999-12-31';
			const eb = b.hold_expected_on ?? '9999-12-31';
			if (ea !== eb) return ea.localeCompare(eb);
		}
		return a.created_at.localeCompare(b.created_at);
	});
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
export function holdLabel(b: HoldFields, today: ISODate): string {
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
export function startReadingDefaults(b: HoldFields, today: ISODate, loanDays = LOAN_DAYS) {
	return {
		status: 'reading' as const,
		started_on: today,
		start_percent: 0,
		goal_type: 'date' as const,
		goal_date: addDays(today, Math.min(GOAL_DAYS, loanDays - 1)),
		goal_pace: null,
		due_date: isHold(b) ? addDays(today, loanDays) : null,
		hold_status: null,
		hold_placed_on: null,
		hold_expected_on: null,
		hold_position: null
	};
}
