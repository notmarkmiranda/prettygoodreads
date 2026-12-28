import { describe, expect, it } from 'vitest';
import { agent } from './contracts/examples.ts';
import type { PicksProgressEvent } from './contracts/agentApi.ts';
import {
	addReasoningChunk,
	loadShowReasoning,
	MAX_PROGRESS_TEXT,
	MAX_REASONING,
	MAX_REJECTED,
	messageText,
	parseProgressEvent,
	progressSteps,
	reasoningText,
	rejectedLine,
	saveShowReasoning,
	SHOW_REASONING_KEY,
	type ReasoningPart
} from './picksProgress.ts';

const ev = (
	step: PicksProgressEvent['step'],
	text: string,
	at: string,
	extra: Partial<PicksProgressEvent> = {}
): PicksProgressEvent => ({ type: 'picks_progress', step, text, at, ...extra });

describe('parseProgressEvent', () => {
	it('accepts the contract example as it is', () => {
		expect(parseProgressEvent(agent.picksProgressCheck)).toEqual(agent.picksProgressCheck);
	});

	it('rejects anything that is not a progress step', () => {
		for (const bad of [
			null,
			'text',
			42,
			{},
			{ ...agent.picksProgressCheck, type: 'other' },
			{ ...agent.picksProgressCheck, step: 'thinking' },
			{ ...agent.picksProgressCheck, text: '   ' },
			{ ...agent.picksProgressCheck, text: 7 },
			{ ...agent.picksProgressCheck, at: undefined }
		])
			expect(parseProgressEvent(bad)).toBeNull();
	});

	it('cleans text, drops bad rejected entries and passed, drops unknown fields', () => {
		const e = parseProgressEvent({
			type: 'picks_progress',
			step: 'check',
			text: '  Checked\n3   picks ',
			at: '2026-12-28T21:00:00Z',
			rejected: [
				{ title: 'Mistborn', reason: 'not by Brandon Sanderson' },
				{ title: '', reason: 'x' },
				{ title: 'No reason' },
				null,
				'Dune'
			],
			passed: -1,
			html: '<b>x</b>'
		});
		expect(e).toEqual({
			type: 'picks_progress',
			step: 'check',
			text: 'Checked 3 picks',
			at: '2026-12-28T21:00:00Z',
			rejected: [{ title: 'Mistborn', reason: 'not by Brandon Sanderson' }]
		});
		expect(parseProgressEvent({ ...e, rejected: [{}], passed: 1.5 })).not.toHaveProperty(
			'rejected'
		);
		expect(parseProgressEvent({ ...e, passed: 0 })?.passed).toBe(0);
	});

	it('caps long text and long rejected lists', () => {
		const e = parseProgressEvent({
			...agent.picksProgressCheck,
			text: 'x'.repeat(1000),
			rejected: Array.from({ length: 30 }, (_, i) => ({ title: `T${i}`, reason: 'r' }))
		});
		expect(e?.text).toHaveLength(MAX_PROGRESS_TEXT);
		expect(e?.text.endsWith('…')).toBe(true);
		expect(e?.rejected).toHaveLength(MAX_REJECTED);
	});
});

describe('rejectedLine', () => {
	it('title, a dash, the reason; markup stays as text', () => {
		expect(rejectedLine({ title: 'Mistborn', reason: 'not by Brandon Sanderson' })).toBe(
			'Mistborn — not by Brandon Sanderson'
		);
		expect(rejectedLine({ title: '<img src=x>', reason: 'r' })).toBe('<img src=x> — r');
	});
});

describe('progressSteps', () => {
	const history = ev('history', 'Read your library', '2026-12-28T21:00:00Z');
	const search = ev('search', 'Searched Open Library: "short"', '2026-12-28T21:00:10Z');
	const check = ev('check', 'Checked 3 picks', '2026-12-28T21:00:20Z', {
		rejected: [{ title: 'Mistborn', reason: 'not by Brandon Sanderson' }]
	});
	const done = ev('done', 'Picked 3 books', '2026-12-28T21:00:30Z');

	it('none: an empty list', () => {
		expect(progressSteps([])).toEqual([]);
	});

	it('newest step is working, the rest finished; check lists rejected lines', () => {
		const steps = progressSteps([history, search, check]);
		expect(steps.map((s) => [s.step, s.finished])).toEqual([
			['history', true],
			['search', true],
			['check', false]
		]);
		expect(steps[2].rejected).toEqual(['Mistborn — not by Brandon Sanderson']);
		expect(steps[0].rejected).toEqual([]);
	});

	it('done, or a finished run, finishes the newest step', () => {
		expect(progressSteps([history, done]).every((s) => s.finished)).toBe(true);
		expect(progressSteps([history, search], false).every((s) => s.finished)).toBe(true);
	});

	it('drops duplicates and keys are unique', () => {
		const steps = progressSteps([history, search, search, { ...history }]);
		expect(steps.map((s) => s.step)).toEqual(['history', 'search']);
		expect(new Set(steps.map((s) => s.key)).size).toBe(2);
		// Two searches with the same text at different times are two steps.
		expect(progressSteps([search, { ...search, at: '2026-12-28T21:00:11Z' }])).toHaveLength(2);
	});

	it('orders by time, arrival for ties or bad times, done always last', () => {
		expect(progressSteps([search, done, history]).map((s) => s.step)).toEqual([
			'history',
			'search',
			'done'
		]);
		const a = ev('search', 'a', 'not a time');
		const b = ev('search', 'b', 'not a time');
		expect(progressSteps([b, a]).map((s) => s.text)).toEqual(['b', 'a']);
		const early = { ...done, at: '2026-12-28T20:00:00Z' };
		expect(progressSteps([early, check]).map((s) => s.step)).toEqual(['check', 'done']);
	});
});

describe('reasoning', () => {
	it('messageText: text and thinking blocks, never tool calls', () => {
		expect(messageText('Plain')).toBe('Plain');
		expect(
			messageText([
				{ type: 'thinking', thinking: 'Hmm. ' },
				{ type: 'text', text: 'Short ones.' },
				{ type: 'tool_use', id: 't', input: { q: 'x' } },
				{ type: 'input_json_delta', partial_json: '{"q"' },
				{ type: 'reasoning', reasoning: ' Done.' },
				'!'
			])
		).toBe('Hmm. Short ones. Done.!');
		expect(messageText(null)).toBe('');
		expect(messageText({ text: 'x' })).toBe('');
	});

	it('pieces add up per message id; whole messages replace', () => {
		let parts: ReasoningPart[] = [];
		parts = addReasoningChunk(parts, [{ type: 'AIMessageChunk', id: 'a', content: 'Look' }, {}]);
		parts = addReasoningChunk(parts, [{ type: 'AIMessageChunk', id: 'b', content: 'Check' }, {}]);
		parts = addReasoningChunk(parts, [{ type: 'AIMessageChunk', id: 'a', content: 'ing' }, {}]);
		expect(parts).toEqual([
			{ id: 'a', text: 'Looking' },
			{ id: 'b', text: 'Check' }
		]);
		parts = addReasoningChunk(parts, { type: 'ai', id: 'b', content: 'Checking picks' });
		expect(parts[1]).toEqual({ id: 'b', text: 'Checking picks' });
		expect(reasoningText(parts)).toBe('Looking\n\nChecking picks');
	});

	it('ignores tool, human and system messages, empty text and junk', () => {
		const parts: ReasoningPart[] = [{ id: 'a', text: 'x' }];
		for (const chunk of [
			[{ type: 'tool', id: 't', content: 'results' }, {}],
			[{ type: 'human', id: 'h', content: 'request' }, {}],
			{ type: 'system', content: 'prompt' },
			[{ type: 'AIMessageChunk', id: 'a', content: [{ type: 'tool_use', input: {} }] }, {}],
			null,
			'text',
			[]
		])
			expect(addReasoningChunk(parts, chunk)).toBe(parts);
	});

	it('pieces without an id join the last message; whole ones without an id are new', () => {
		let parts: ReasoningPart[] = [];
		parts = addReasoningChunk(parts, { type: 'AIMessageChunk', content: 'One' });
		parts = addReasoningChunk(parts, { type: 'AIMessageChunk', content: ' two' });
		parts = addReasoningChunk(parts, { type: 'ai', content: 'Three' });
		expect(parts.map((p) => p.text)).toEqual(['One two', 'Three']);
		expect(new Set(parts.map((p) => p.id)).size).toBe(2);
	});

	it('stops adding pieces past the cap', () => {
		const parts: ReasoningPart[] = [{ id: 'a', text: 'x'.repeat(MAX_REASONING) }];
		expect(addReasoningChunk(parts, { type: 'AIMessageChunk', id: 'a', content: 'more' })).toBe(
			parts
		);
	});
});

describe('Show reasoning choice', () => {
	it('saved and read back; off by default; broken storage is ignored', () => {
		const data = new Map<string, string>();
		const store = {
			getItem: (k: string) => data.get(k) ?? null,
			setItem: (k: string, v: string) => void data.set(k, v)
		};
		expect(loadShowReasoning(store)).toBe(false);
		saveShowReasoning(true, store);
		expect(data.get(SHOW_REASONING_KEY)).toBe('1');
		expect(loadShowReasoning(store)).toBe(true);
		saveShowReasoning(false, store);
		expect(loadShowReasoning(store)).toBe(false);
		const broken = {
			getItem: () => {
				throw new Error('denied');
			},
			setItem: () => {
				throw new Error('full');
			}
		};
		expect(loadShowReasoning(broken)).toBe(false);
		expect(() => saveShowReasoning(true, broken)).not.toThrow();
		expect(loadShowReasoning(null)).toBe(false);
	});
});
