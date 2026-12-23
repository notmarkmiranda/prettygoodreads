import { describe, expect, it, vi } from 'vitest';
import { agent } from './contracts/examples.ts';
import { AiDisabledError, createAgentClient, type AgentClientDeps } from './agentClient.ts';
import type { PicksRequest } from './contracts/agentApi.ts';

const req: PicksRequest = { kind: 'picks', trigger: 'weekly', outcomes: [] };
let ids = 0;
const base = (over: Partial<AgentClientDeps> = {}): AgentClientDeps => ({
	url: '',
	aiEnabled: async () => true,
	accessToken: async () => 'token-123',
	stubDelay: 0,
	newId: () => `id-${++ids}`,
	...over
});
const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('agent client', () => {
	it('stub: the contract example with fresh ids, no network', async () => {
		const fetch = vi.fn();
		const c = createAgentClient(base({ fetch }));
		expect(c.stubbed).toBe(true);
		const a = await c.picks(req);
		const b = await c.picks({ ...req, trigger: 'ask', ask: 'something short' });
		expect(a.picks).toEqual(agent.picksResponse.picks);
		expect(a.setId).not.toBe(b.setId);
		expect(a.traceId).not.toBe(a.setId);
		expect(a.message).toBeNull();
		expect(b.message).toContain('something short');
		expect((await c.recap({ kind: 'recap', year: 2026 })).cards).toEqual(agent.recapResponse.cards);
		expect(fetch).not.toHaveBeenCalled();
	});

	it('AI switch off: no call at all, stub or real', async () => {
		const fetch = vi.fn();
		for (const url of ['', 'https://agent.example/run']) {
			const c = createAgentClient(base({ url, fetch, aiEnabled: async () => false }));
			await expect(c.picks(req)).rejects.toBeInstanceOf(AiDisabledError);
			await expect(c.recap({ kind: 'recap', year: 2026 })).rejects.toBeInstanceOf(AiDisabledError);
		}
		expect(fetch).not.toHaveBeenCalled();
	});

	it('live app without an agent: unavailable, never the stub, nothing to save', async () => {
		const fetch = vi.fn();
		const c = createAgentClient(base({ fetch, allowStub: false }));
		expect(c.available).toBe(false);
		await expect(c.picks(req)).rejects.toBeInstanceOf(AiDisabledError);
		await expect(c.recap({ kind: 'recap', year: 2026 })).rejects.toBeInstanceOf(AiDisabledError);
		expect(fetch).not.toHaveBeenCalled();
		// With a real endpoint it's available whatever allowStub says.
		expect(
			createAgentClient(base({ url: 'https://agent.example', allowStub: false })).available
		).toBe(true);
	});

	it('posts the request with the reader token and parses the reply', async () => {
		const fetch = vi.fn(async () => json(agent.picksResponse));
		const c = createAgentClient(base({ url: 'https://agent.example/run', fetch }));
		expect(c.stubbed).toBe(false);
		expect(await c.picks(agent.picksRequest)).toEqual(agent.picksResponse);
		const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://agent.example/run');
		expect(init.method).toBe('POST');
		expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-123');
		expect(JSON.parse(init.body as string)).toEqual(agent.picksRequest);
	});

	it('errors: no session, a failed call, the server-side switch, a bad reply', async () => {
		const url = 'https://agent.example/run';
		await expect(
			createAgentClient(base({ url, accessToken: async () => null, fetch: vi.fn() })).picks(req)
		).rejects.toThrow(/Sign in/);
		await expect(
			createAgentClient(base({ url, fetch: async () => json({}, 500) })).picks(req)
		).rejects.toThrow(/500/);
		await expect(
			createAgentClient(
				base({ url, fetch: async () => json({ error: 'ai_disabled' }, 403) })
			).picks(req)
		).rejects.toBeInstanceOf(AiDisabledError);
		await expect(
			createAgentClient(base({ url, fetch: async () => json({ kind: 'picks' }) })).picks(req)
		).rejects.toThrow(/unexpected reply/);
	});
});
