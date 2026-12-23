import { describe, expect, it } from 'vitest';
import { agent } from './contracts/examples.ts';
import {
	changedSince,
	currentSet,
	openPicks,
	outcomesFor,
	parsePicksResponse,
	pickKey,
	reacted,
	rowsFromResponse,
	setAgeDays,
	suppressedKeys,
	triggerOnOpen,
	unreportedOutcomes,
	visiblePicks,
	type ChangeSignals,
	type SavedPick
} from './picks.ts';

// Local-time instants, so day counts follow the device calendar like the app.
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour);
const iso = (day: number, hour = 10) => at(day, hour).toISOString();

let n = 0;
function pick(over: Partial<SavedPick> = {}): SavedPick {
	n++;
	return {
		id: `p${n}`,
		set_id: 'set-a',
		position: 1,
		trigger: 'weekly',
		title: `Book ${n}`,
		author: 'Someone',
		total_pages: 300,
		open_library_id: null,
		isbn: null,
		cover_url: null,
		reason: 'Because.',
		pace_note: null,
		from_up_next: false,
		book_id: null,
		trace_id: 'trace-a',
		agent_version: 'picks-v1',
		shown_at: iso(1),
		outcome: null,
		outcome_at: null,
		later_status: null,
		set_reaction: null,
		set_reaction_at: null,
		feedback_sent_at: null,
		...over
	};
}

/** A set of three shown on `day`. */
const set = (id: string, day: number, over: Partial<SavedPick>[] = [{}, {}, {}]) =>
	over.map((o, i) =>
		pick({ set_id: id, trace_id: `trace-${id}`, position: i + 1, shown_at: iso(day), ...o })
	);

const quiet: ChangeSignals = { lastLogAt: null, lastFinishedOn: null };
const timings = { pick_swap_days: 14 };

describe('currentSet and openPicks', () => {
	it('is the newest set, in position order', () => {
		const rows = [...set('old', 1), ...set('new', 5).reverse()];
		expect(currentSet(rows).map((p) => [p.set_id, p.position])).toEqual([
			['new', 1],
			['new', 2],
			['new', 3]
		]);
		expect(currentSet([])).toEqual([]);
	});

	it('open picks are the unanswered ones', () => {
		const s = set('a', 1, [{ outcome: 'added' }, {}, { outcome: 'skipped' }]);
		expect(openPicks(s).map((p) => p.position)).toEqual([2]);
	});

	it('a swap is not a reaction; anything else is', () => {
		expect(reacted(set('a', 1))).toBe(false);
		expect(reacted(set('a', 1, [{ outcome: 'swapped' }]))).toBe(false);
		for (const o of ['added', 'started', 'skipped', 'dismissed'] as const)
			expect(reacted(set('a', 1, [{ outcome: o }, {}]))).toBe(true);
	});
});

describe('changedSince', () => {
	const s = set('a', 10);
	it('nothing happened', () => expect(changedSince(s, quiet)).toBe(false));
	it('a log after the set was shown', () => {
		expect(changedSince(s, { ...quiet, lastLogAt: iso(10, 11) })).toBe(true);
		expect(changedSince(s, { ...quiet, lastLogAt: iso(10, 9) })).toBe(false);
	});
	it('a finish on a later day (same-day finishes show up as logs)', () => {
		expect(changedSince(s, { ...quiet, lastFinishedOn: '2026-12-11' })).toBe(true);
		expect(changedSince(s, { ...quiet, lastFinishedOn: '2026-12-10' })).toBe(false);
	});
	it('a reaction to the picks', () =>
		expect(changedSince(set('a', 10, [{ outcome: 'skipped' }]), quiet)).toBe(true));
	it('no set at all counts as changed', () => expect(changedSince([], quiet)).toBe(true));
});

describe('triggerOnOpen', () => {
	const logged = { ...quiet, lastLogAt: iso(3) };

	it('first set once there is some history', () => {
		expect(triggerOnOpen([], quiet, timings, at(20))).toBeNull();
		expect(triggerOnOpen([], logged, timings, at(20))).toBe('weekly');
		expect(triggerOnOpen([], { ...quiet, lastFinishedOn: '2026-01-01' }, timings, at(20))).toBe(
			'weekly'
		);
	});

	it('weekly: 7 days on and something changed', () => {
		const rows = set('a', 1);
		expect(triggerOnOpen(rows, logged, timings, at(7))).toBeNull(); // 6 days
		expect(triggerOnOpen(rows, logged, timings, at(8))).toBe('weekly'); // 7 days
		expect(triggerOnOpen(rows, logged, timings, at(8, 0))).toBe('weekly'); // calendar days, not hours
	});

	it('no change: keep showing the current set until the swap window', () => {
		const rows = set('a', 1);
		expect(triggerOnOpen(rows, quiet, timings, at(8))).toBeNull();
		expect(triggerOnOpen(rows, quiet, timings, at(14))).toBeNull(); // 13 days
		expect(triggerOnOpen(rows, quiet, timings, at(15))).toBe('swap'); // 14 days
	});

	it('the swap window comes from app settings', () => {
		expect(triggerOnOpen(set('a', 1), quiet, { pick_swap_days: 3 }, at(4))).toBe('swap');
		expect(triggerOnOpen(set('a', 1), quiet, { pick_swap_days: 3 }, at(3))).toBeNull();
	});

	it('a set the reader reacted to is never swapped, but counts as a change for weekly', () => {
		const rows = set('a', 1, [{ outcome: 'added', outcome_at: iso(2) }, {}, {}]);
		expect(triggerOnOpen(rows, quiet, { pick_swap_days: 3 }, at(5))).toBeNull();
		expect(triggerOnOpen(rows, quiet, timings, at(8))).toBe('weekly');
	});

	it('all three answered: the box is empty until the next weekly set', () => {
		const rows = set('a', 1, [
			{ outcome: 'added' },
			{ outcome: 'skipped' },
			{ outcome: 'skipped' }
		]);
		expect(visiblePicks(rows, at(3), 56)).toEqual([]);
		expect(triggerOnOpen(rows, quiet, timings, at(3))).toBeNull();
		expect(triggerOnOpen(rows, quiet, timings, at(8))).toBe('weekly');
	});

	it('dismissed with the X: hidden, and a new set comes with the next weekly check', () => {
		const rows = set('a', 1, [
			{ outcome: 'dismissed' },
			{ outcome: 'dismissed' },
			{ outcome: 'dismissed' }
		]);
		expect(visiblePicks(rows, at(2), 56)).toEqual([]);
		expect(triggerOnOpen(rows, quiet, timings, at(30))).toBe('weekly');
	});

	it('looks only at the newest set', () => {
		const rows = [...set('old', 1), ...set('new', 10)];
		expect(triggerOnOpen(rows, logged, timings, at(12))).toBeNull();
		expect(setAgeDays(currentSet(rows), at(12))).toBe(2);
	});
});

describe('cool-down and never-again', () => {
	const now = at(20);
	it('skipped is suppressed forever', () => {
		const h = [
			pick({ set_id: 'x', title: 'Dune', outcome: 'skipped', outcome_at: '2020-01-01T00:00:00Z' })
		];
		expect(suppressedKeys(h, now, 56).has(pickKey('Dune', 'Someone'))).toBe(true);
	});

	it('dismissed and swapped only within the cool-down', () => {
		const h = [
			pick({ set_id: 'x', title: 'Recent', outcome: 'dismissed', outcome_at: iso(10) }),
			pick({ set_id: 'x', title: 'Old', outcome: 'swapped', outcome_at: '2026-09-01T12:00:00Z' })
		];
		const keys = suppressedKeys(h, now, 56);
		expect(keys.has(pickKey('Recent', 'Someone'))).toBe(true);
		expect(keys.has(pickKey('Old', 'Someone'))).toBe(false);
		expect(suppressedKeys(h, now, 0).size).toBe(0);
		expect(suppressedKeys(h, now, 11).has(pickKey('Recent', 'Someone'))).toBe(true);
		expect(suppressedKeys(h, now, 10).has(pickKey('Recent', 'Someone'))).toBe(false);
	});

	it('added and started books are not suppressed', () => {
		const h = [
			pick({ outcome: 'added', outcome_at: iso(19) }),
			pick({ outcome: 'started', outcome_at: iso(19) })
		];
		expect(suppressedKeys(h, now, 56).size).toBe(0);
	});

	it('a repeat of a skipped book is hidden from the box; the rest of the set shows', () => {
		const h = [
			pick({
				set_id: 'old',
				title: 'The Hobbit',
				author: 'J.R.R. Tolkien',
				outcome: 'skipped',
				outcome_at: iso(2),
				shown_at: iso(1)
			}),
			...set('new', 15, [
				{ title: 'Hobbit: There and Back Again', author: 'J. R. R. Tolkien' },
				{ title: 'Other' }
			])
		];
		expect(visiblePicks(h, now, 56).map((p) => p.title)).toEqual(['Other']);
	});

	it('pickKey ignores case, accents, punctuation, a leading article and subtitles', () => {
		expect(pickKey('The Night Circus', 'Erin Morgenstern')).toBe(
			pickKey('night circus: a novel', 'erin  morgenstern')
		);
		expect(pickKey('Café', null)).toBe(pickKey('cafe', ''));
		expect(pickKey('Dune', 'A')).not.toBe(pickKey('Dune', 'B'));
	});
});

describe('outcomes for the agent', () => {
	it('sends answered or later-finished picks not yet reported', () => {
		const rows = [
			pick({ outcome: 'skipped' }),
			pick({ outcome: 'added', feedback_sent_at: iso(2) }),
			pick({ outcome: 'added', later_status: 'finished', feedback_sent_at: null }),
			pick({ outcome: null })
		];
		expect(unreportedOutcomes(rows).map((r) => r.id)).toEqual([rows[0].id, rows[2].id]);
		expect(outcomesFor('weekly', rows)).toEqual([
			{
				traceId: 'trace-a',
				setId: 'set-a',
				position: 1,
				outcome: 'skipped',
				laterStatus: null,
				setReaction: null
			},
			{
				traceId: 'trace-a',
				setId: 'set-a',
				position: 1,
				outcome: 'added',
				laterStatus: 'finished',
				setReaction: null
			}
		]);
	});

	it('sends a thumbs on the set even before any pick is answered', () => {
		const rows = [
			pick({ set_reaction: 'down' }),
			pick({ set_reaction: 'up', feedback_sent_at: iso(1) })
		];
		expect(unreportedOutcomes(rows).map((r) => r.id)).toEqual([rows[0].id]);
		expect(outcomesFor('weekly', rows)).toEqual([
			expect.objectContaining({ outcome: null, setReaction: 'down' })
		]);
	});

	it('a swap reports the open picks of the current set as swapped', () => {
		const rows = set('a', 1, [{ outcome: 'skipped' }, {}, {}]);
		expect(outcomesFor('swap', rows).map((r) => [r.position, r.outcome])).toEqual([
			[1, 'skipped'],
			[2, 'swapped'],
			[3, 'swapped']
		]);
		expect(outcomesFor('finished', rows)).toHaveLength(1);
	});
});

describe('saving a response', () => {
	it('maps the contract example to rows', () => {
		const rows = rowsFromResponse(agent.picksResponse, 'finished', new Set());
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({
			set_id: agent.picksResponse.setId,
			position: 1,
			trigger: 'finished',
			title: 'The Night Circus',
			total_pages: 387,
			pace_note: 'About 10 days at your pace',
			trace_id: agent.picksResponse.traceId,
			agent_version: 'picks-v1',
			book_id: null
		});
		// The Up next pick's book isn't in this reader's library: its id is dropped.
		expect(rows[1]).toMatchObject({ from_up_next: true, book_id: null });
		const own = rowsFromResponse(
			agent.picksResponse,
			'weekly',
			new Set([agent.picksResponse.picks[1].bookId!])
		);
		expect(own[1].book_id).toBe(agent.picksResponse.picks[1].bookId);
	});

	it('trims overlong text to the column limits', () => {
		const res = {
			...agent.picksResponse,
			picks: [
				{
					...agent.picksResponse.picks[0],
					title: 'x'.repeat(900),
					reason: 'y'.repeat(2000),
					pages: 0
				}
			]
		};
		const [row] = rowsFromResponse(res, 'ask', new Set());
		expect(row.title).toHaveLength(500);
		expect(row.reason).toHaveLength(1000);
		expect(row.total_pages).toBeNull();
	});
});

describe('parsePicksResponse', () => {
	it('accepts the contract example', () => {
		expect(parsePicksResponse(JSON.parse(JSON.stringify(agent.picksResponse)))).toEqual(
			agent.picksResponse
		);
	});

	it('accepts an empty set', () => {
		expect(parsePicksResponse({ ...agent.picksResponse, picks: [] }).picks).toEqual([]);
	});

	it('rejects the wrong shape', () => {
		const p = agent.picksResponse.picks[0];
		for (const bad of [
			null,
			{ ...agent.picksResponse, kind: 'recap' },
			{ ...agent.picksResponse, setId: 1 },
			{ ...agent.picksResponse, picks: [p, p] },
			{ ...agent.picksResponse, picks: [{ ...p, position: 4 }] },
			{ ...agent.picksResponse, picks: [{ ...p, title: ' ' }] },
			{ ...agent.picksResponse, picks: [{ ...p, author: 3 }] },
			{ ...agent.picksResponse, picks: [{ ...p, pages: '300' }] },
			{
				...agent.picksResponse,
				picks: [p, { ...p, position: 2 }, { ...p, position: 3 }, { ...p, position: 1 }]
			}
		])
			expect(() => parsePicksResponse(bad)).toThrow(/unexpected reply/);
	});
});
