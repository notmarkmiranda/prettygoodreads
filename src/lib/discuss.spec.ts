import { describe, expect, it } from 'vitest';
import { agent } from './contracts/examples.ts';
import type { DiscussMessage } from './contracts/agentApi.ts';
import {
	appendTurn,
	cleanQuestions,
	discussPercent,
	discussRequest,
	lastMessages,
	MAX_MESSAGE_LENGTH,
	MAX_MESSAGES,
	openQuestions,
	parseDiscussResponse,
	parseMessages,
	setReaction,
	shouldCheckIn,
	spoilerLabel,
	toggleReaction
} from './discuss.ts';

const BOOK = agent.discussRequest.bookId;
const at = '2026-12-28T20:14:00Z';

describe('discussPercent and spoilerLabel', () => {
	it('0 for Up next, 100 for finished, rounded and clamped otherwise', () => {
		expect(discussPercent('up_next', 55)).toBe(0);
		expect(discussPercent('finished', 40)).toBe(100);
		expect(discussPercent('reading', 42.4)).toBe(42);
		expect(discussPercent('abandoned', 17.6)).toBe(18);
		expect(discussPercent('reading', 130)).toBe(100);
		expect(discussPercent('reading', Number.NaN)).toBe(0);
	});

	it('says how far the spoiler guard goes', () => {
		expect(spoilerLabel(0)).toBe("No spoilers: you haven't started");
		expect(spoilerLabel(42)).toBe('Spoiler-free up to 42%');
		expect(spoilerLabel(41.6)).toBe('Spoiler-free up to 42%');
		expect(spoilerLabel(100)).toBe('Whole book');
	});
});

describe('discussRequest', () => {
	it('opens with message null when nothing is saved and nothing typed', () => {
		expect(discussRequest(BOOK, [], null)).toEqual(agent.discussOpenRequest);
		expect(discussRequest(BOOK, [], '   ')).toEqual(agent.discussOpenRequest);
	});

	it("sends the reader's trimmed text", () => {
		expect(discussRequest(BOOK, [], `  ${agent.discussRequest.message}\n`)).toEqual(
			agent.discussRequest
		);
	});

	it('needs text once the discussion has started, and not too much', () => {
		const saved: DiscussMessage[] = [{ role: 'agent', text: 'Hi', at }];
		expect(() => discussRequest(BOOK, saved, '')).toThrow(/Write something/);
		expect(() => discussRequest(BOOK, [], 'x'.repeat(MAX_MESSAGE_LENGTH + 1))).toThrow(/under/);
	});

	it('a check-in on a saved discussion sends message null', () => {
		const saved: DiscussMessage[] = [{ role: 'agent', text: 'Hi', at }];
		expect(discussRequest(BOOK, saved, null, { checkIn: true })).toEqual({
			kind: 'discuss',
			bookId: BOOK,
			message: null
		});
	});
});

describe('parseDiscussResponse', () => {
	it('accepts the contract example', () => {
		expect(parseDiscussResponse(agent.discussResponse, BOOK)).toEqual(agent.discussResponse);
	});

	it('cleans questions and clamps the spoiler limit', () => {
		const r = parseDiscussResponse(
			{
				...agent.discussResponse,
				reply: '  Hello  ',
				questions: [' One? ', 'One?', '', 7, 'Two?', 'Three?', 'Four?', 'Five?', 'Six?'],
				spoilerLimitPercent: 120
			},
			BOOK
		);
		expect(r.reply).toBe('Hello');
		expect(r.questions).toEqual(['One?', 'Two?', 'Three?', 'Four?', 'Five?']);
		expect(r.spoilerLimitPercent).toBe(100);
	});

	it('not knowing the book well means grounded', () => {
		expect(
			parseDiscussResponse({ ...agent.discussResponse, knowledge: 'some' }, BOOK).grounded
		).toBe(true);
		const odd = parseDiscussResponse({ ...agent.discussResponse, knowledge: 'lots' }, BOOK);
		expect(odd).toMatchObject({ knowledge: 'none', grounded: true });
	});

	it('refuses other kinds, another book, an empty reply or missing ids', () => {
		const bad = [
			null,
			agent.picksResponse,
			{ ...agent.discussResponse, bookId: 'other' },
			{ ...agent.discussResponse, reply: '  ' },
			{ ...agent.discussResponse, traceId: undefined },
			{ ...agent.discussResponse, spoilerLimitPercent: 'lots' }
		];
		for (const r of bad) expect(() => parseDiscussResponse(r, BOOK)).toThrow(/unexpected reply/);
	});
});

describe('saved messages', () => {
	const res = parseDiscussResponse(
		{ ...agent.discussResponse, questions: ['What do you think?'] },
		BOOK
	);
	const now = new Date('2026-12-28T21:00:00Z');

	it('an opening turn saves just the agent message, with questions, trace id, spoiler limit and grounded', () => {
		expect(appendTurn([], null, res, now)).toEqual([
			{
				role: 'agent',
				text: res.reply,
				at: '2026-12-28T21:00:00.000Z',
				traceId: res.traceId,
				questions: ['What do you think?'],
				spoilerLimitPercent: 42,
				grounded: false
			}
		]);
	});

	it('a reply turn appends the reader message, then the agent message', () => {
		const saved: DiscussMessage[] = [{ role: 'agent', text: 'Hi', at }];
		const out = appendTurn(saved, 'I liked it', { ...res, questions: [] }, now);
		expect(out.map((m) => [m.role, m.text])).toEqual([
			['agent', 'Hi'],
			['reader', 'I liked it'],
			['agent', res.reply]
		]);
		expect(out[2]).not.toHaveProperty('questions');
		expect(saved).toHaveLength(1);
	});

	it('keeps at most MAX_MESSAGES, dropping the oldest', () => {
		const full: DiscussMessage[] = Array.from({ length: MAX_MESSAGES }, (_, i) => ({
			role: 'reader',
			text: `m${i}`,
			at
		}));
		const out = appendTurn(full, 'new', res, now);
		expect(out).toHaveLength(MAX_MESSAGES);
		expect(out[0].text).toBe('m2');
		expect(out.at(-1)!.role).toBe('agent');
	});

	it('parseMessages keeps only well-formed messages (questions and trace ids on agent ones)', () => {
		expect(
			parseMessages([
				{ role: 'agent', text: 'Hi', at, questions: ['Q?', ''], traceId: 't1' },
				{ role: 'reader', text: 'Hey', at, questions: ['no'], traceId: 'no' },
				{ role: 'system', text: 'x', at },
				{ role: 'reader', text: '  ', at },
				{ role: 'reader', text: 'no date' },
				'junk',
				null
			])
		).toEqual([
			{ role: 'agent', text: 'Hi', at, questions: ['Q?'], traceId: 't1' },
			{ role: 'reader', text: 'Hey', at }
		]);
		expect(parseMessages({ not: 'an array' })).toEqual([]);
	});

	it('parseMessages keeps a valid spoiler limit and grounded flag on agent messages only', () => {
		expect(
			parseMessages([
				{ role: 'agent', text: 'A', at, spoilerLimitPercent: 42, grounded: true },
				{ role: 'agent', text: 'B', at, spoilerLimitPercent: 0, grounded: false },
				{ role: 'agent', text: 'C', at, spoilerLimitPercent: 42.5, grounded: 'yes' },
				{ role: 'agent', text: 'D', at, spoilerLimitPercent: 101 },
				{ role: 'agent', text: 'E', at, spoilerLimitPercent: -1, grounded: null },
				{ role: 'agent', text: 'F', at, spoilerLimitPercent: '42' },
				{ role: 'reader', text: 'G', at, spoilerLimitPercent: 42, grounded: true }
			])
		).toEqual([
			{ role: 'agent', text: 'A', at, spoilerLimitPercent: 42, grounded: true },
			{ role: 'agent', text: 'B', at, spoilerLimitPercent: 0, grounded: false },
			{ role: 'agent', text: 'C', at },
			{ role: 'agent', text: 'D', at },
			{ role: 'agent', text: 'E', at },
			{ role: 'agent', text: 'F', at },
			{ role: 'reader', text: 'G', at }
		]);
	});

	it('lastMessages trims to the last few', () => {
		const m: DiscussMessage[] = Array.from({ length: 8 }, (_, i) => ({
			role: 'reader',
			text: String(i),
			at
		}));
		expect(lastMessages(m).map((x) => x.text)).toEqual(['2', '3', '4', '5', '6', '7']);
		expect(lastMessages(m, 0)).toEqual([]);
	});
});

describe('question suggestions', () => {
	it("offers the agent's latest questions until the reader answers", () => {
		const opened: DiscussMessage[] = [{ role: 'agent', text: 'Hi', at, questions: ['A?', 'B?'] }];
		expect(openQuestions(opened)).toEqual(['A?', 'B?']);
		expect(openQuestions([...opened, { role: 'reader', text: 'A!', at }])).toEqual([]);
		expect(openQuestions([...opened, { role: 'agent', text: 'More', at }])).toEqual([]);
		expect(openQuestions([])).toEqual([]);
	});

	it('cleanQuestions ignores non-arrays', () => {
		expect(cleanQuestions('Q?')).toEqual([]);
	});
});

describe('shouldCheckIn', () => {
	const agentAt = (spoilerLimitPercent?: number): DiscussMessage => ({
		role: 'agent',
		text: 'Hi',
		at,
		...(spoilerLimitPercent === undefined ? {} : { spoilerLimitPercent })
	});

	it('checks in when the reader moved into a new stage', () => {
		expect(shouldCheckIn([agentAt(0)], 1)).toBe(true); // started
		expect(shouldCheckIn([agentAt(95)], 100)).toBe(true); // finished
		expect(shouldCheckIn([agentAt(0)], 100)).toBe(true);
	});

	it('checks in after 10 points or more, not fewer', () => {
		expect(shouldCheckIn([agentAt(42)], 52)).toBe(true);
		expect(shouldCheckIn([agentAt(42)], 80)).toBe(true);
		expect(shouldCheckIn([agentAt(42)], 51)).toBe(false);
		expect(shouldCheckIn([agentAt(1)], 10)).toBe(false);
	});

	it('not when progress is the same or went back', () => {
		expect(shouldCheckIn([agentAt(42)], 42)).toBe(false);
		expect(shouldCheckIn([agentAt(42)], 20)).toBe(false);
		expect(shouldCheckIn([agentAt(0)], 0)).toBe(false);
		expect(shouldCheckIn([agentAt(100)], 100)).toBe(false);
	});

	it('uses the latest agent message, even with a reader message after it', () => {
		const reader: DiscussMessage = { role: 'reader', text: 'Hm', at };
		expect(shouldCheckIn([agentAt(0), agentAt(50), reader], 55)).toBe(false);
		expect(shouldCheckIn([agentAt(50), agentAt(0), reader], 5)).toBe(true);
	});

	it('not for older saves without a spoiler limit, or no agent message', () => {
		expect(shouldCheckIn([agentAt(42), agentAt()], 90)).toBe(false);
		expect(shouldCheckIn([{ role: 'reader', text: 'Hm', at }], 90)).toBe(false);
		expect(shouldCheckIn([], 90)).toBe(false);
		expect(shouldCheckIn([agentAt(0)], Number.NaN)).toBe(false);
	});
});

describe('reactions', () => {
	const msgs: DiscussMessage[] = [
		{ role: 'agent', text: 'Hi', at, traceId: 't1' },
		{ role: 'reader', text: 'Hey', at },
		{ role: 'agent', text: 'More', at, traceId: 't2', reaction: 'down' }
	];

	it('toggleReaction sets the tapped one, or clears it when tapped again', () => {
		expect(toggleReaction(undefined, 'up')).toBe('up');
		expect(toggleReaction('down', 'up')).toBe('up');
		expect(toggleReaction('up', 'up')).toBeNull();
		expect(toggleReaction('down', 'down')).toBeNull();
	});

	it('setReaction sets, changes and clears one agent message, in a new list', () => {
		const up = setReaction(msgs, 0, 'up');
		expect(up).not.toBe(msgs);
		expect(up[0]).toEqual({ role: 'agent', text: 'Hi', at, traceId: 't1', reaction: 'up' });
		expect(up.slice(1)).toEqual(msgs.slice(1));
		expect(msgs[0].reaction).toBeUndefined();
		expect(setReaction(msgs, 2, 'up')[2].reaction).toBe('up');
		const cleared = setReaction(msgs, 2, null);
		expect(cleared[2]).toEqual({ role: 'agent', text: 'More', at, traceId: 't2' });
		expect('reaction' in cleared[2]).toBe(false);
	});

	it('setReaction leaves reader messages and bad indexes alone', () => {
		expect(setReaction(msgs, 1, 'up')).toBe(msgs);
		expect(setReaction(msgs, 9, 'up')).toBe(msgs);
		expect(setReaction(msgs, -1, 'up')).toBe(msgs);
	});

	it('parseMessages keeps valid reactions on agent messages only', () => {
		expect(
			parseMessages([
				{ role: 'agent', text: 'A', at, reaction: 'up' },
				{ role: 'agent', text: 'B', at, reaction: 'down' },
				{ role: 'agent', text: 'C', at, reaction: 'meh' },
				{ role: 'agent', text: 'D', at, reaction: 1 },
				{ role: 'reader', text: 'E', at, reaction: 'up' }
			])
		).toEqual([
			{ role: 'agent', text: 'A', at, reaction: 'up' },
			{ role: 'agent', text: 'B', at, reaction: 'down' },
			{ role: 'agent', text: 'C', at },
			{ role: 'agent', text: 'D', at },
			{ role: 'reader', text: 'E', at }
		]);
	});

	it('a reaction survives a save and reload (parseMessages of what was saved)', () => {
		const saved = setReaction(msgs, 0, 'up');
		expect(parseMessages(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
	});
});
