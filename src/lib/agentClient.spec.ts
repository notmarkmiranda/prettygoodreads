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
	type AgentClientDeps,
	type AgentConversation,
	type AgentRunner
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

/** A fake SDK client: records what was asked and answers with `result`. */
function fakeRunner(result: unknown | (() => unknown)) {
	let threads = 0;
	const runner = {
		threads: { create: vi.fn(async () => ({ thread_id: `thread-${++threads}` })) },
		runs: {
			wait: vi.fn(async () => (typeof result === 'function' ? (result as () => unknown)() : result))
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
		const [threadId, assistant, payload] = runner.runs.wait.mock.calls[0] as unknown as [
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
		const input = payload.input as { messages: { role: string; content: string }[] };
		expect(input.messages).toHaveLength(1);
		expect(input.messages[0].role).toBe('user');
		expect(JSON.parse(input.messages[0].content)).toEqual(agent.picksRequest);
		// The token is in no message.
		expect(JSON.stringify(payload.input)).not.toContain('token-123');
	});

	it('over HTTP with the real SDK: Bearer header, no API key, thread then wait', async () => {
		const { sdkRunner } = await import('./agentClient.ts');
		const calls: { url: string; init: RequestInit }[] = [];
		const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			calls.push({ url: String(url), init: init ?? {} });
			const body = String(url).endsWith('/threads')
				? { thread_id: 'thread-http' }
				: { messages: [], structured_response: agent.picksResponse };
			return new Response(JSON.stringify(body), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		});
		const c = createAgentClient(
			base({ url: URL, makeRunner: sdkRunner(fetch as unknown as typeof globalThis.fetch) })
		);
		expect(await c.picks(agent.picksRequest)).toEqual(agent.picksResponse);
		expect(calls.map((x) => [x.init.method, x.url])).toEqual([
			['POST', `${URL}/threads`],
			['POST', `${URL}/threads/thread-http/runs/wait`]
		]);
		for (const { init } of calls) {
			const headers = new Headers(init.headers);
			expect(headers.get('authorization')).toBe('Bearer token-123');
			expect(headers.get('x-api-key')).toBeNull();
		}
		const body = JSON.parse(String(calls[1].init.body));
		expect(body.assistant_id).toBe('goodpages-agent');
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
		const threadsUsed = runner.runs.wait.mock.calls.map((call) => (call as unknown[])[0]);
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
