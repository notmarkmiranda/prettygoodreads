import { describe, expect, it } from 'vitest';
import { agent, yearFacts } from './contracts/examples.ts';
import { CARD_IDS } from './contracts/yearFacts.ts';
import { yearCards } from './yearCards.ts';
import {
	applyRecapCopy,
	cardOrder,
	copyMode,
	mergeFeedback,
	recapBannerReady,
	shouldBuildRecap,
	toStoredCopy,
	toggleReaction,
	withFeedback,
	type BuildInput
} from './recap.ts';

const now = new Date('2026-12-28T12:00:00Z');
const base: BuildInput = {
	year: 2026,
	today: '2026-12-28',
	cutoff: '2026-12-22',
	aiOn: true,
	viewing: false,
	row: null,
	now
};
const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

describe('shouldBuildRecap', () => {
	it('builds the current year after the cutoff with no saved row', () => {
		expect(shouldBuildRecap(base)).toBe('insert');
	});

	it('waits until the cutoff day is over', () => {
		expect(shouldBuildRecap({ ...base, today: '2026-12-22' })).toBeNull();
		expect(shouldBuildRecap({ ...base, today: '2026-11-30' })).toBeNull();
		expect(shouldBuildRecap({ ...base, today: '2026-12-23' })).toBe('insert');
	});

	it('never with AI off, while viewing, or for another year', () => {
		expect(shouldBuildRecap({ ...base, aiOn: false })).toBeNull();
		expect(shouldBuildRecap({ ...base, viewing: true })).toBeNull();
		expect(shouldBuildRecap({ ...base, year: 2025, cutoff: '2025-12-22' })).toBeNull();
	});

	it('never rebuilds a ready recap', () => {
		expect(
			shouldBuildRecap({ ...base, row: { status: 'ready', created_at: minsAgo(9999) } })
		).toBeNull();
	});

	it('leaves a fresh build alone and takes over a stale one', () => {
		expect(
			shouldBuildRecap({ ...base, row: { status: 'building', created_at: minsAgo(3) } })
		).toBeNull();
		expect(
			shouldBuildRecap({ ...base, row: { status: 'building', created_at: minsAgo(10) } })
		).toBe('retry');
		expect(shouldBuildRecap({ ...base, row: { status: 'failed', created_at: minsAgo(60) } })).toBe(
			'retry'
		);
		expect(shouldBuildRecap({ ...base, row: { status: 'building', created_at: 'nope' } })).toBe(
			'retry'
		);
	});
});

describe('recapBannerReady', () => {
	it('with AI on, the current year waits for a ready recap', () => {
		expect(recapBannerReady(2026, '2026-12-28', true, null)).toBe(false);
		expect(recapBannerReady(2026, '2026-12-28', true, 'building')).toBe(false);
		expect(recapBannerReady(2026, '2026-12-28', true, 'ready')).toBe(true);
	});
	it('AI off or last year: ready at once', () => {
		expect(recapBannerReady(2026, '2026-12-28', false, null)).toBe(true);
		expect(recapBannerReady(2026, '2027-01-04', true, null)).toBe(true);
	});
});

describe('toStoredCopy', () => {
	it('keeps the contract example as it is', () => {
		expect(toStoredCopy(agent.recapResponse, 2026)).toEqual(agent.recapResponse);
	});

	it('drops unknown cards, empty or overlong lines, and bad fields', () => {
		const out = toStoredCopy(
			{
				kind: 'recap',
				year: 2026,
				traceId: 't',
				agentVersion: 'v',
				cards: {
					intro: { line: '  Hello\n there ', passedFactCheck: true },
					bogus: { line: 'x', passedFactCheck: true },
					streak: { line: '', passedFactCheck: true },
					favorite: { line: 'y'.repeat(401), passedFactCheck: true },
					didNotLand: { line: 'Fine.', passedFactCheck: 'yes' }
				},
				readerType: { name: 'X', description: 5 },
				order: ['coverWall', 'nope', 'coverWall']
			},
			2026
		);
		expect(out?.cards).toEqual({
			intro: { line: 'Hello there', passedFactCheck: true },
			didNotLand: { line: 'Fine.', passedFactCheck: false }
		});
		expect(out?.readerType).toBeNull();
		expect(out?.order?.[0]).toBe('coverWall');
		expect(out?.order).toHaveLength(CARD_IDS.length);
	});

	it('null for something that is not a recap of that year, or has nothing usable', () => {
		expect(toStoredCopy(null, 2026)).toBeNull();
		expect(toStoredCopy(agent.picksResponse, 2026)).toBeNull();
		expect(toStoredCopy(agent.recapResponse, 2025)).toBeNull();
		expect(toStoredCopy({ kind: 'recap', cards: {}, readerType: null }, 2026)).toBeNull();
	});
});

describe('cardOrder', () => {
	it('fills in missing cards and ignores junk', () => {
		expect(cardOrder(null)).toBeNull();
		expect(cardOrder(['x'])).toBeNull();
		const o = cardOrder(['streak', 'intro']);
		expect(o?.slice(0, 3)).toEqual(['streak', 'intro', 'bigNumber']);
		expect(new Set(o)).toEqual(new Set(CARD_IDS));
	});
});

describe('applyRecapCopy', () => {
	const cards = yearCards(yearFacts);
	const byId = (cs: typeof cards) => Object.fromEntries(cs.map((c) => [c.id, c]));

	it('no copy: template cards unchanged', () => {
		expect(applyRecapCopy(cards, null)).toBe(cards);
	});

	it('uses AI lines that passed the fact check, templates for the rest', () => {
		const copy = toStoredCopy(
			{
				...agent.recapResponse,
				cards: {
					...agent.recapResponse.cards,
					streak: { line: '111 days in a row!', passedFactCheck: false },
					intro: { line: 'Hi Mark.', passedFactCheck: true }
				}
			},
			2026
		);
		const t = byId(cards);
		const c = byId(applyRecapCopy(cards, copy));
		expect(c.bigNumber.line).toBe('4 books, 1,030 pages, and one very good October.');
		expect(c.bigNumber.detail).toBeUndefined();
		expect(c.bigNumber.big).toBe(t.bigNumber.big);
		expect(c.streak).toEqual(t.streak);
		expect(c.intro.line).toBe('Hi Mark.');
		expect(c.intro.detail).toBe(t.intro.detail);
	});

	it('reader type: AI description, rules-based name', () => {
		const c = byId(applyRecapCopy(cards, toStoredCopy(agent.recapResponse, 2026)));
		expect(c.readerType.line).toBe('Short bursts, big finishes: your favorite took 6 days.');
		expect(c.readerType.big).toBe(byId(cards).readerType.big);
	});

	it('follows the suggested order', () => {
		const copy = toStoredCopy({ ...agent.recapResponse, order: ['coverWall', 'intro'] }, 2026);
		const ids = applyRecapCopy(cards, copy).map((c) => c.id);
		expect(ids.slice(0, 3)).toEqual(['coverWall', 'intro', 'bigNumber']);
		expect(ids).toHaveLength(cards.length);
	});
});

describe('copyMode', () => {
	const on = { aiOn: true, hasCopy: true, isAdmin: false, param: null };
	it('AI copy when on and saved', () => {
		expect(copyMode(on)).toBe('ai');
	});
	it('templates with AI off or no copy', () => {
		expect(copyMode({ ...on, aiOn: false })).toBe('template');
		expect(copyMode({ ...on, hasCopy: false })).toBe('template');
		expect(copyMode({ ...on, aiOn: false, isAdmin: true, param: 'ai' })).toBe('template');
	});
	it('only the admin can ask for templates', () => {
		expect(copyMode({ ...on, param: 'template' })).toBe('ai');
		expect(copyMode({ ...on, isAdmin: true, param: 'template' })).toBe('template');
	});
});

describe('feedback', () => {
	it('merges rows by card', () => {
		expect(
			mergeFeedback([
				{ card: 'intro', reaction: 'up', shares: 2 },
				{ card: 'streak', reaction: null, shares: '1' },
				{ card: 'bogus', reaction: 'up', shares: 1 },
				{ card: 'favorite', reaction: 'meh', shares: -3 }
			])
		).toEqual({
			intro: { reaction: 'up', shares: 2 },
			streak: { reaction: null, shares: 1 },
			favorite: { reaction: null, shares: 0 }
		});
	});

	it('tapping the same reaction clears it', () => {
		expect(toggleReaction(null, 'up')).toBe('up');
		expect(toggleReaction('up', 'up')).toBeNull();
		expect(toggleReaction('up', 'down')).toBe('down');
	});

	it('records reactions and counts shares', () => {
		let f = withFeedback({}, 'intro', { reaction: 'down' });
		expect(f.intro).toEqual({ reaction: 'down', shares: 0 });
		f = withFeedback(f, 'intro', { share: true });
		f = withFeedback(f, 'intro', { share: true });
		expect(f.intro).toEqual({ reaction: 'down', shares: 2 });
	});
});
