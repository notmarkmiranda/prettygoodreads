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
	spoilerLabel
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

	it('an opening turn saves just the agent message, with questions and trace id', () => {
		expect(appendTurn([], null, res, now)).toEqual([
			{
				role: 'agent',
				text: res.reply,
				at: '2026-12-28T21:00:00.000Z',
				traceId: res.traceId,
				questions: ['What do you think?']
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
