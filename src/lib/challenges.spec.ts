import { describe, expect, it } from 'vitest';
import {
	booksFor,
	defaultTitle,
	monthPeriod,
	paceLabel,
	pagesFor,
	periodLabel,
	progressOf,
	promptResults,
	streaks,
	yearPeriod,
	type Challenge,
	type ChallengeBook,
	type Prompt
} from './challenges';

const ch = (over: Partial<Challenge> = {}): Challenge => ({
	id: 'c',
	title: 't',
	kind: 'books',
	target: 12,
	...yearPeriod(2027),
	tag: null,
	referred_by: null,
	...over
});
const bk = (
	id: string,
	finished_on: string | null,
	over: Partial<ChallengeBook> = {}
): ChallengeBook => ({
	id,
	title: id,
	status: finished_on ? 'finished' : 'reading',
	finished_on,
	total_pages: 300,
	tags: [],
	referred_by: null,
	...over
});
const prompt = (over: Partial<Prompt>): Prompt => ({
	id: over.text ?? 'p',
	challenge_id: 'c',
	position: 0,
	text: 'p',
	rule_min_pages: null,
	rule_tag: null,
	rule_referred_by: null,
	book_id: null,
	...over
});

describe('books challenges', () => {
	const books = [
		bk('a', '2027-01-10', { tags: ['sci-fi'] }),
		bk('b', '2027-03-02', { referred_by: 'Tyler' }),
		bk('c', '2026-12-31'), // before the period
		bk('d', null), // still reading
		bk('a2', '2027-06-01', { tags: ['sci-fi'] }) // a reread: its own row, counts again
	];
	it('counts finished books in the period, newest first, rereads included', () => {
		expect(booksFor(ch(), books).map((b) => b.id)).toEqual(['a2', 'b', 'a']);
	});
	it('filters by tag and by recommender (any spelling)', () => {
		expect(booksFor(ch({ tag: 'sci-fi' }), books).map((b) => b.id)).toEqual(['a2', 'a']);
		expect(booksFor(ch({ referred_by: ' tyler ' }), books).map((b) => b.id)).toEqual(['b']);
	});
	it('says how far ahead or behind an even pace you are, and projects the year', () => {
		// Jul 1: day 182 of 365 → even pace for 12 is ~5.98; 3 read → ~3 behind.
		const p = progressOf(ch(), books, [], [], '2027-07-01');
		expect(p).toMatchObject({ state: 'active', current: 3, target: 12, done: false });
		expect(paceLabel(ch(), p)).toBe('2 books behind');
		expect(p.projection).toBe(6);
		expect(
			paceLabel(ch({ target: 3 }), progressOf(ch({ target: 3 }), books, [], [], '2027-07-01'))
		).toBe('Done');
	});
	it('knows upcoming and ended challenges', () => {
		expect(progressOf(ch(), books, [], [], '2026-12-01').state).toBe('upcoming');
		expect(paceLabel(ch(), progressOf(ch(), books, [], [], '2028-01-02'))).toBe('Ended');
	});
});

describe('pages challenges', () => {
	it('sums logged pages in the period plus whole unlogged books finished in it', () => {
		const c = ch({ kind: 'pages', target: 1000, ...monthPeriod(2027, 2) });
		const books = [bk('logged', '2027-02-10'), bk('imported', '2027-02-20', { total_pages: 250 })];
		const days = [
			{ book_id: 'logged', logged_on: '2027-01-31', pages: 40 }, // before February
			{ book_id: 'logged', logged_on: '2027-02-01', pages: 60.4 },
			{ book_id: 'logged', logged_on: '2027-02-10', pages: 100 }
		];
		// 60.4 + 100 logged; the logged book's 300 pages are not added again; +250 imported.
		expect(pagesFor(c, books, days)).toBe(410);
	});
});

describe('checklist challenges', () => {
	const books = [
		bk('short', '2027-02-01', { total_pages: 180, tags: ['poetry'] }),
		bk('long', '2027-03-01', { total_pages: 640 }),
		bk('picked', '2027-04-01'),
		bk('later', null)
	];
	it('meets prompts by a picked book, or the earliest book a rule matches', () => {
		const r = promptResults(
			ch({ kind: 'checklist', target: null }),
			[
				prompt({ text: 'Over 500 pages', position: 0, rule_min_pages: 500 }),
				prompt({ text: 'Poetry', position: 1, rule_tag: 'poetry' }),
				prompt({ text: 'Friend pick', position: 2, book_id: 'picked' }),
				prompt({ text: 'Not yet', position: 3, book_id: 'later' }),
				prompt({ text: 'Open', position: 4 })
			],
			books
		);
		expect(r.map((x) => [x.prompt.text, x.book?.id ?? null, x.how])).toEqual([
			['Over 500 pages', 'long', 'rule'],
			['Poetry', 'short', 'rule'],
			['Friend pick', 'picked', 'picked'],
			['Not yet', null, null],
			['Open', null, null]
		]);
		expect(r[3].pending?.id).toBe('later');
	});
	it('talks about prompts, not books, when pacing a checklist', () => {
		const c = ch({ kind: 'checklist', target: null });
		const p = progressOf(
			c,
			[],
			[],
			[prompt({ text: 'a' }), prompt({ text: 'b' }), prompt({ text: 'c' })],
			'2027-12-01'
		);
		expect(paceLabel(c, p)).toBe('2 prompts behind');
	});

	it('progress is prompts met out of prompts', () => {
		const p = progressOf(
			ch({ kind: 'checklist', target: null }),
			books,
			[],
			[prompt({ text: 'a', rule_min_pages: 500 }), prompt({ text: 'b' })],
			'2027-05-01'
		);
		expect(p).toMatchObject({ current: 1, target: 2, done: false });
	});
});

describe('streaks', () => {
	it('counts the current run if it reaches today or yesterday, and the longest', () => {
		const dates = [
			'2027-01-01',
			'2027-01-02',
			'2027-01-03',
			'2027-01-07',
			'2027-01-08',
			'2027-01-08'
		];
		expect(streaks(dates, '2027-01-08')).toEqual({ current: 2, longest: 3 });
		expect(streaks(dates, '2027-01-09')).toEqual({ current: 2, longest: 3 }); // yesterday still counts
		expect(streaks(dates, '2027-01-10')).toEqual({ current: 0, longest: 3 });
		expect(streaks([], '2027-01-10')).toEqual({ current: 0, longest: 0 });
	});
});

describe('labels', () => {
	it('names periods and default titles', () => {
		expect(periodLabel(yearPeriod(2027))).toBe('2027');
		expect(periodLabel(monthPeriod(2026, 12))).toBe('Dec 2026');
		expect(monthPeriod(2028, 2).ends_on).toBe('2028-02-29');
		expect(periodLabel({ starts_on: '2027-01-05', ends_on: '2027-03-01' })).toBe(
			'Jan 5 – Mar 1, 2027'
		);
		expect(defaultTitle(ch({ target: 30 }))).toBe('30 books in 2027');
		expect(defaultTitle(ch({ target: 5, tag: 'sci-fi', referred_by: 'Tyler' }))).toBe(
			'#sci-fi from Tyler: 5 books in 2027'
		);
		expect(defaultTitle(ch({ kind: 'pages', target: 10000, ...monthPeriod(2027, 1) }))).toBe(
			'10,000 pages in Jan 2027'
		);
	});
});
