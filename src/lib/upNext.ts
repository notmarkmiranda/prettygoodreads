/** Mapping between the Up next form and the book's hold fields. */
import type { Book, BookInput } from './data.ts';
import type { UpNextFormValue } from './components/UpNextForm.svelte';
import { daysBetween, localToday } from './progress.ts';
import { expectedFromWeeks } from './holds.ts';
import { extrasToRow } from './tags.ts';

export function blankUpNext(): UpNextFormValue {
	return {
		title: '',
		author: '',
		cover_url: null,
		external_id: null,
		total_pages: null,
		hold: 'none',
		wait_weeks: null,
		hold_position: null,
		position: 'bottom',
		position_number: null,
		tags: [],
		referred_by: ''
	};
}

export function upNextFromBook(b: Book): UpNextFormValue {
	const today = localToday();
	return {
		title: b.title,
		author: b.author ?? '',
		cover_url: b.cover_url,
		external_id: b.external_id,
		total_pages: b.total_pages,
		hold: b.hold_status ?? 'none',
		wait_weeks: b.hold_expected_on
			? Math.max(Math.round(daysBetween(today, b.hold_expected_on) / 7), 0)
			: null,
		hold_position: b.hold_position,
		position: 'bottom',
		position_number: null,
		tags: b.tags,
		referred_by: b.referred_by ?? ''
	};
}

/**
 * Form → book fields. `existing` keeps hold_placed_on and the expected date when
 * the wait wasn't changed, so editing a title doesn't shift the estimate.
 */
export function upNextToBook(
	v: UpNextFormValue,
	existing?: Book
): Partial<BookInput> & { status: 'up_next' } {
	const today = localToday();
	const waiting = v.hold === 'waiting';
	const keptWeeks = existing ? upNextFromBook(existing).wait_weeks : null;
	const expected =
		waiting && v.wait_weeks !== null
			? existing?.hold_expected_on && v.wait_weeks === keptWeeks
				? existing.hold_expected_on
				: expectedFromWeeks(v.wait_weeks, today)
			: null;
	return {
		status: 'up_next',
		title: v.title,
		author: v.author.trim() || null,
		cover_url: v.cover_url,
		external_id: v.external_id,
		total_pages: v.total_pages,
		hold_status: v.hold === 'none' ? null : v.hold,
		hold_placed_on: v.hold === 'none' ? null : (existing?.hold_placed_on ?? today),
		hold_expected_on: expected,
		hold_position: waiting ? v.hold_position : null,
		...extrasToRow(v)
	};
}
