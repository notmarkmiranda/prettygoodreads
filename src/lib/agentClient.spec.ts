import { describe, expect, it, vi } from 'vitest';
import { agent } from './contracts/examples.ts';
import {
	AGENT_AI_OFF_TEXT,
	AiDisabledError,
	ASSISTANT_ID,
	createAgentClient,
	DISCUSS_UNAVAILABLE,
	friendlyError,
	runSawAiOff,
	streamPicksRun,
	stubProgress,
	type AgentClientDeps,
	type AgentConversation,
	type AgentRunner,
	type StreamPart
} from './agentClient.ts';
import type { PicksRequest } from './contracts/agentApi.ts';

const req: PicksRequest = { kind: 'picks', trigger: 'weekly', outcomes: [] };
const URL = 'https://goodpages-agent.example.langgraph.app';
let ids = 0;
const base = (over: Partial<AgentClientDeps> = {}): AgentClientDeps => ({
	url: '',
	aiEnabled: async () => true,
	accessToken: async () => 'token-123',
	stubDelay: 0,
	newId: () => `id-${++ids}`,
	...over
});

/**
 * A fake SDK client: records what was asked and answers with `result` (a wait,
 * a join, or a stream of one `values` event).
 */
function fakeRunner(result: unknown | (() => unknown)) {
	let threads = 0;
	const answer = async () => (typeof result === 'function' ? (result as () => unknown)() : result);
	const runner = {
		threads: { create: vi.fn(async () => ({ thread_id: `thread-${++threads}` })) },
		runs: {
			wait: vi.fn(answer),
			join: vi.fn(answer),
			stream: vi.fn<AgentRunner['runs']['stream']>(async function* () {
				yield { event: 'values', data: await answer() };
			})
		}
	} satisfies AgentRunner;
	const makeRunner = vi.fn(async () => runner);
	return { runner, makeRunner };
}

describe('agent client: stub and switch', () => {
	it('stub: the contract example with fresh ids, no agent call', async () => {
		const { makeRunner } = fakeRunner({});
		const c = createAgentClient(base({ makeRunner }));
		expect(c.stubbed).toBe(true);
		const a = await c.picks(req);
		const b = await c.picks({ ...req, trigger: 'ask', ask: 'something short' });
		expect(a.picks).toEqual(agent.picksResponse.picks);
		expect(a.setId).not.toBe(b.setId);
		expect(a.traceId).not.toBe(a.setId);
		expect(a.message).toBeNull();
		expect(b.message).toContain('something short');
		expect((await c.recap({ kind: 'recap', year: 2026 })).cards).toEqual(agent.recapResponse.cards);
		expect(makeRunner).not.toHaveBeenCalled();
	});

	it('AI switch off: no call at all, stub or real', async () => {
		const { makeRunner } = fakeRunner({});
		for (const url of ['', URL]) {
			const c = createAgentClient(base({ url, makeRunner, aiEnabled: async () => false }));
			await expect(c.picks(req)).rejects.toBeInstanceOf(AiDisabledError);
			await expect(c.recap({ kind: 'recap', year: 2026 })).rejects.toBeInstanceOf(AiDisabledError);
		}
		expect(makeRunner).not.toHaveBeenCalled();
	});

	it('live app without an agent: unavailable, never the stub, nothing to save', async () => {
		const { makeRunner } = fakeRunner({});
		const c = createAgentClient(base({ makeRunner, allowStub: false }));
		expect(c.available).toBe(false);
		await expect(c.picks(req)).rejects.toBeInstanceOf(AiDisabledError);
		await expect(c.recap({ kind: 'recap', year: 2026 })).rejects.toBeInstanceOf(AiDisabledError);
		expect(makeRunner).not.toHaveBeenCalled();
		// With a real endpoint it's available whatever allowStub says.
		expect(createAgentClient(base({ url: URL, allowStub: false })).available).toBe(true);
	});
});

describe('agent client: the deployed agent', () => {
	it('creates a thread, sends the token in the header and under context.auth, parses structured_response', async () => {
		const { runner, makeRunner } = fakeRunner({
			messages: [],
			structured_response: agent.picksResponse
		});
		const c = createAgentClient(base({ url: URL, makeRunner, allowStub: false }));
		expect(c.stubbed).toBe(false);
		const signal = new AbortController().signal;
		expect(await c.picks(agent.picksRequest, { signal })).toEqual(agent.picksResponse);

		// The SDK client is built for this deployment with the reader's token (Bearer header).
		expect(makeRunner).toHaveBeenCalledWith(URL, 'token-123');
		expect(runner.threads.create).toHaveBeenCalledTimes(1);
		// Picks stream the run; nothing waits.
		expect(runner.runs.wait).not.toHaveBeenCalled();
		const [threadId, assistant, payload] = runner.runs.stream.mock.calls[0] as unknown as [
			string,
			string,
			Record<string, unknown>
		];
		expect(threadId).toBe('thread-1');
		expect(assistant).toBe(ASSISTANT_ID);
		expect(assistant).toBe('goodpages-agent');
		// Nested under auth, never top-level (top-level context leaks into traces).
		expect(payload.context).toEqual({ auth: { supabase_token: 'token-123' } });
		expect(payload.signal).toBe(signal);
		// Steps and the final state; the model's messages only for admins.
		expect(payload.streamMode).toEqual(['custom', 'values']);
		const input = payload.input as { messages: { role: string; content: string }[] };
		expect(input.messages).toHaveLength(1);
		expect(input.messages[0].role).toBe('user');
		expect(JSON.parse(input.messages[0].content)).toEqual(agent.picksRequest);
		// The token is in no message.
		expect(JSON.stringify(payload.input)).not.toContain('token-123');
	});

	it('over HTTP with the real SDK: Bearer header, no API key, thread then stream', async () => {
		const { sdkRunner } = await import('./agentClient.ts');
		const calls: { url: string; init: RequestInit }[] = [];
		const sse = [
			['metadata', { run_id: 'run-http' }],
			['custom', agent.picksProgressCheck],
			['values', { messages: [], structured_response: agent.picksResponse }]
		]
			.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
			.join('');
		const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			calls.push({ url: String(url), init: init ?? {} });
			if (String(url).endsWith('/runs/stream'))
				return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
			return new Response(JSON.stringify({ thread_id: 'thread-http' }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		});
		const c = createAgentClient(
			base({ url: URL, makeRunner: sdkRunner(fetch as unknown as typeof globalThis.fetch) })
		);
		const steps: unknown[] = [];
		expect(await c.picks(agent.picksRequest, { onProgress: (e) => steps.push(e) })).toEqual(
			agent.picksResponse
		);
		expect(steps).toEqual([agent.picksProgressCheck]);
		expect(calls.map((x) => [x.init.method, x.url])).toEqual([
			['POST', `${URL}/threads`],
			['POST', `${URL}/threads/thread-http/runs/stream`]
		]);
		for (const { init } of calls) {
			const headers = new Headers(init.headers);
			expect(headers.get('authorization')).toBe('Bearer token-123');
			expect(headers.get('x-api-key')).toBeNull();
		}
		const body = JSON.parse(String(calls[1].init.body));
		expect(body.assistant_id).toBe('goodpages-agent');
		expect(body.stream_mode).toEqual(['custom', 'values']);
		expect(body.context).toEqual({ auth: { supabase_token: 'token-123' } });
		expect(JSON.parse(body.input.messages[0].content)).toEqual(agent.picksRequest);
	});

	it('over HTTP: a failed run is not retried (no second paid run)', async () => {
		const { sdkRunner } = await import('./agentClient.ts');
		const fetch = vi.fn(async (url: string | URL | Request) =>
			String(url).endsWith('/threads')
				? new Response(JSON.stringify({ thread_id: 't' }), { status: 200 })
				: new Response('gateway timeout', { status: 504 })
		);
		const c = createAgentClient(
			base({ url: URL, makeRunner: sdkRunner(fetch as unknown as typeof globalThis.fetch) })
		);
		await expect(c.picks(req)).rejects.toThrow(/Couldn't get picks right now/);
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('a new thread per run, but one thread for an Ask conversation', async () => {
		const { runner, makeRunner } = fakeRunner({ structured_response: agent.picksResponse });
		const c = createAgentClient(base({ url: URL, makeRunner }));
		await c.picks(req);
		await c.picks(req);
		expect(runner.threads.create).toHaveBeenCalledTimes(2);

		const conversation: AgentConversation = { threadId: null };
		const ask = { ...req, trigger: 'ask' as const, ask: 'something short' };
		await c.picks(ask, { conversation });
		expect(conversation.threadId).toBe('thread-3');
		await c.picks({ ...ask, ask: 'not that one' }, { conversation });
		expect(runner.threads.create).toHaveBeenCalledTimes(3);
		const threadsUsed = runner.runs.stream.mock.calls.map((call) => (call as unknown[])[0]);
		expect(threadsUsed).toEqual(['thread-1', 'thread-2', 'thread-3', 'thread-3']);
	});

	it('a run whose tools report AI off shows nothing', async () => {
		const { makeRunner } = fakeRunner({
			messages: [
				{ type: 'human', content: JSON.stringify(req) },
				{ type: 'tool', content: `${AGENT_AI_OFF_TEXT} Stop: return your final answer now.` }
			],
			structured_response: { ...agent.picksResponse, picks: [] }
		});
		const c = createAgentClient(base({ url: URL, makeRunner }));
		await expect(c.picks(req)).rejects.toBeInstanceOf(AiDisabledError);
	});

	it('errors: no session, no structured_response, a bad reply, HTTP and network failures', async () => {
		const ok = fakeRunner({ structured_response: agent.picksResponse });
		await expect(
			createAgentClient(
				base({ url: URL, makeRunner: ok.makeRunner, accessToken: async () => null })
			).picks(req)
		).rejects.toThrow(/Sign in/);
		expect(ok.makeRunner).not.toHaveBeenCalled();

		const none = fakeRunner({ messages: [] });
		await expect(
			createAgentClient(base({ url: URL, makeRunner: none.makeRunner })).picks(req)
		).rejects.toThrow(/Couldn't get picks right now/);

		const bad = fakeRunner({ structured_response: { kind: 'picks' } });
		await expect(
			createAgentClient(base({ url: URL, makeRunner: bad.makeRunner })).picks(req)
		).rejects.toThrow(/unexpected reply/);

		const httpError = (status: number) =>
			Object.assign(new Error(`HTTP ${status}: nope`), { status });
		for (const [status, message] of [
			[401, /Sign in/],
			[403, /Sign in/],
			[429, /Try again in a minute/],
			[500, /Couldn't get picks right now/]
		] as const) {
			const failing = fakeRunner(() => {
				throw httpError(status);
			});
			await expect(
				createAgentClient(base({ url: URL, makeRunner: failing.makeRunner })).picks(req)
			).rejects.toThrow(message);
		}

		const offline = fakeRunner({});
		offline.runner.threads.create.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await expect(
			createAgentClient(base({ url: URL, makeRunner: offline.makeRunner })).picks(req)
		).rejects.toThrow(/Couldn't get picks right now/);
	});

	it('recaps go the same way and must come back as a recap', async () => {
		const good = fakeRunner({ structured_response: agent.recapResponse });
		const c = createAgentClient(base({ url: URL, makeRunner: good.makeRunner }));
		expect(await c.recap({ kind: 'recap', year: 2026 })).toEqual(agent.recapResponse);
		const wrong = fakeRunner({ structured_response: agent.picksResponse });
		await expect(
			createAgentClient(base({ url: URL, makeRunner: wrong.makeRunner })).recap({
				kind: 'recap',
				year: 2026
			})
		).rejects.toThrow(/unexpected reply/);
	});
});

describe('agent client: streamed picks', () => {
	const done = { messages: [], structured_response: agent.picksResponse };
	const step = (text: string, at = '2026-12-28T21:00:00Z') => ({
		type: 'picks_progress',
		step: 'search',
		text,
		at
	});
	const payload = {
		input: { messages: [{ role: 'user' as const, content: '{}' }] },
		context: { auth: { supabase_token: 'token-123' } }
	};
	/** A runner whose stream yields `parts`, then throws `fail` if given. */
	function streaming(parts: StreamPart[], fail?: unknown, runId?: string) {
		const { runner, makeRunner } = fakeRunner(done);
		runner.runs.stream.mockImplementation(async function* (_t, _a, p) {
			if (runId) p.onRunCreated?.({ run_id: runId });
			for (const part of parts) yield part;
			if (fail) throw fail;
		});
		return { runner, makeRunner };
	}

	it('valid custom chunks go to onProgress; the last values chunk is the result', async () => {
		const { runner, makeRunner } = streaming([
			{ event: 'metadata', data: { run_id: 'run-1' } },
			{ event: 'custom', data: step('Searched Open Library: "short"') },
			{ event: 'custom', data: { type: 'something_else' } },
			{ event: 'custom|critic:1', data: agent.picksProgressCheck },
			{ event: 'values', data: { messages: [] } },
			{ event: 'values', data: done }
		]);
		const seen: unknown[] = [];
		const c = createAgentClient(base({ url: URL, makeRunner }));
		expect(await c.picks(req, { onProgress: (e) => seen.push(e) })).toEqual(agent.picksResponse);
		expect(seen).toEqual([step('Searched Open Library: "short"'), agent.picksProgressCheck]);
		expect(runner.runs.join).not.toHaveBeenCalled();
		expect(runner.runs.wait).not.toHaveBeenCalled();
	});

	it('no custom events (an agent without steps): the same result, no progress', async () => {
		const { makeRunner } = fakeRunner(done);
		const onProgress = vi.fn();
		const c = createAgentClient(base({ url: URL, makeRunner }));
		expect(await c.picks(req, { onProgress })).toEqual(agent.picksResponse);
		expect(onProgress).not.toHaveBeenCalled();
	});

	it('admins: messages-tuple too, AI text per message to onReasoning, tool chunks ignored', async () => {
		const { runner, makeRunner } = streaming([
			{ event: 'messages', data: [{ type: 'AIMessageChunk', id: 'm1', content: 'Looking ' }, {}] },
			{ event: 'messages', data: [{ type: 'tool', id: 't1', content: '{"results":[]}' }, {}] },
			{
				event: 'messages',
				data: [
					{
						type: 'AIMessageChunk',
						id: 'm1',
						content: [
							{ type: 'text', text: 'for short books.' },
							{ type: 'tool_use', input: '{}' }
						]
					},
					{}
				]
			},
			{ event: 'values', data: done }
		]);
		const reasoning: unknown[] = [];
		const c = createAgentClient(base({ url: URL, makeRunner }));
		await c.picks(req, { onReasoning: (r) => reasoning.push(r) });
		const [, , p] = runner.runs.stream.mock.calls[0];
		expect(p.streamMode).toEqual(['custom', 'values', 'messages-tuple']);
		expect(reasoning.at(-1)).toEqual([{ id: 'm1', text: 'Looking for short books.' }]);
		expect(reasoning).toHaveLength(2);
	});

	it('a broken stream after the run started joins that run (never a second run)', async () => {
		const { runner, makeRunner } = streaming(
			[{ event: 'custom', data: step('Read your library') }],
			new TypeError('network error'),
			'run-7'
		);
		const seen: unknown[] = [];
		const c = createAgentClient(base({ url: URL, makeRunner }));
		expect(await c.picks(req, { onProgress: (e) => seen.push(e) })).toEqual(agent.picksResponse);
		expect(seen).toHaveLength(1);
		expect(runner.runs.join).toHaveBeenCalledWith('thread-1', 'run-7', { signal: undefined });
		expect(runner.runs.wait).not.toHaveBeenCalled();
	});

	it('a run id from the metadata event, an error event, or no values: join', async () => {
		for (const parts of [
			[
				{ event: 'metadata', data: { run_id: 'run-m' } },
				{ event: 'error', data: { message: 'boom' } }
			],
			[{ event: 'metadata', data: { run_id: 'run-m' } }]
		]) {
			const { runner } = streaming(parts);
			expect(await streamPicksRun(runner, 'thread-x', payload)).toEqual(done);
			expect(runner.runs.join).toHaveBeenCalledWith('thread-x', 'run-m', { signal: undefined });
		}
	});

	it('a refused stream request (an agent that cannot stream) waits instead', async () => {
		const { runner } = streaming([], Object.assign(new Error('HTTP 422'), { status: 422 }));
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await streamPicksRun(runner, 'thread-x', payload)).toEqual(done);
		expect(runner.runs.wait).toHaveBeenCalledWith('thread-x', ASSISTANT_ID, payload);
		warn.mockRestore();
	});

	it('no fallback for sign-in, rate limits, 5xx or network errors before a run id, or aborts', async () => {
		for (const fail of [
			Object.assign(new Error('HTTP 401'), { status: 401 }),
			Object.assign(new Error('HTTP 429'), { status: 429 }),
			Object.assign(new Error('HTTP 502'), { status: 502 }),
			new TypeError('Failed to fetch'),
			new DOMException('Aborted', 'AbortError')
		]) {
			const { runner } = streaming([], fail);
			await expect(streamPicksRun(runner, 'thread-x', payload)).rejects.toBe(fail);
			expect(runner.runs.wait).not.toHaveBeenCalled();
			expect(runner.runs.join).not.toHaveBeenCalled();
		}
		// Aborted with a run id: still no join.
		const ctrl = new AbortController();
		ctrl.abort();
		const abort = new DOMException('Aborted', 'AbortError');
		const { runner } = streaming([], abort, 'run-1');
		await expect(
			streamPicksRun(runner, 'thread-x', { ...payload, signal: ctrl.signal })
		).rejects.toBe(abort);
		expect(runner.runs.join).not.toHaveBeenCalled();
	});

	it('a callback that throws does not break the run', async () => {
		const { runner } = streaming([
			{ event: 'custom', data: step('Read your library') },
			{ event: 'values', data: done }
		]);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const result = await streamPicksRun(runner, 't', payload, {
			onProgress: () => {
				throw new Error('ui bug');
			}
		});
		expect(result).toEqual(done);
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});

	it('AI off seen in the streamed final state still hides picks', async () => {
		const { makeRunner } = streaming([
			{
				event: 'values',
				data: {
					messages: [{ type: 'tool', content: AGENT_AI_OFF_TEXT }],
					structured_response: agent.picksResponse
				}
			}
		]);
		await expect(
			createAgentClient(base({ url: URL, makeRunner })).picks(req)
		).rejects.toBeInstanceOf(AiDisabledError);
	});

	it('recaps and discuss still wait; nothing streams', async () => {
		const { runner, makeRunner } = fakeRunner({ structured_response: agent.recapResponse });
		await createAgentClient(base({ url: URL, makeRunner })).recap({ kind: 'recap', year: 2026 });
		expect(runner.runs.wait).toHaveBeenCalledTimes(1);
		expect(runner.runs.stream).not.toHaveBeenCalled();
	});

	it('stub (dev): sample steps over the delay, ending with done', async () => {
		const seen: { step: string }[] = [];
		const c = createAgentClient(base());
		await c.picks(req, { onProgress: (e) => seen.push(e) });
		expect(seen.map((e) => e.step)).toEqual(['history', 'search', 'check', 'done']);
		expect(stubProgress(() => 'x').every((e) => e.at === 'x')).toBe(true);
	});
});

describe('agent client helpers', () => {
	it('runSawAiOff: only tool messages count', () => {
		expect(runSawAiOff(null)).toBe(false);
		expect(runSawAiOff({ messages: [] })).toBe(false);
		expect(runSawAiOff({ messages: [{ type: 'ai', content: AGENT_AI_OFF_TEXT }] })).toBe(false);
		expect(runSawAiOff({ messages: [{ type: 'tool', content: AGENT_AI_OFF_TEXT }] })).toBe(true);
		expect(
			runSawAiOff({ messages: [{ role: 'tool', content: [{ text: AGENT_AI_OFF_TEXT }] }] })
		).toBe(true);
	});

	it('friendlyError keeps aborts as they are', () => {
		const abort = new DOMException('Aborted', 'AbortError');
		expect(friendlyError(abort)).toBe(abort);
		expect(friendlyError(undefined).message).toMatch(/Try again/);
	});
});

describe('agent client: discuss', () => {
	it('stub: questions when opening, the example reply otherwise', async () => {
		const c = createAgentClient(base());
		const open = await c.discuss(agent.discussOpenRequest);
		expect(open.questions.length).toBeGreaterThanOrEqual(3);
		expect(open.bookId).toBe(agent.discussOpenRequest.bookId);
		const reply = await c.discuss(agent.discussRequest);
		expect(reply.reply).toBe(agent.discussResponse.reply);
		expect(reply.questions).toEqual([]);
	});

	it('sends DiscussRequest as the message on a new thread each turn, parses the reply', async () => {
		const { runner, makeRunner } = fakeRunner({ structured_response: agent.discussResponse });
		const c = createAgentClient(base({ url: URL, makeRunner }));
		expect(await c.discuss(agent.discussRequest)).toEqual(agent.discussResponse);
		await c.discuss(agent.discussRequest);
		expect(runner.threads.create).toHaveBeenCalledTimes(2);
		const payload = runner.runs.wait.mock.calls[0] as unknown as [
			string,
			string,
			{ input: { messages: { content: string }[] } }
		];
		expect(JSON.parse(payload[2].input.messages[0].content)).toEqual(agent.discussRequest);
	});

	it("an agent without discuss: 'not available yet', never a crash", async () => {
		for (const result of [
			{ messages: [] },
			{ structured_response: agent.picksResponse },
			{ structured_response: { ...agent.discussResponse, bookId: 'someone-else' } }
		]) {
			const { makeRunner } = fakeRunner(result);
			await expect(
				createAgentClient(base({ url: URL, makeRunner })).discuss(agent.discussRequest)
			).rejects.toThrow(DISCUSS_UNAVAILABLE);
		}
		const failing = vi.fn(async () => {
			throw Object.assign(new Error('boom'), { status: 500 });
		});
		const runner = {
			threads: { create: async () => ({ thread_id: 't' }) },
			runs: { wait: failing }
		} as unknown as AgentRunner;
		await expect(
			createAgentClient(base({ url: URL, makeRunner: async () => runner })).discuss(
				agent.discussRequest
			)
		).rejects.toThrow(/book club/);
	});

	it('AI off: no call', async () => {
		const { makeRunner } = fakeRunner({});
		const c = createAgentClient(base({ url: URL, makeRunner, aiEnabled: async () => false }));
		await expect(c.discuss(agent.discussRequest)).rejects.toBeInstanceOf(AiDisabledError);
		expect(makeRunner).not.toHaveBeenCalled();
	});
});
