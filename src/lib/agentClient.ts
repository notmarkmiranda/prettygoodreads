/**
 * Calls the picks and recap agent (contract C4) with the reader's Supabase
 * access token as `Authorization: Bearer`. With no agent URL configured, a
 * stub answers with the contract examples after a short delay, so every
 * screen works without the agent. Nothing is sent while the admin AI switch
 * is off. The wired-up instance is in agent.ts; this file has no app imports
 * so it can be tested.
 */
import type {
	AgentRequest,
	PicksRequest,
	PicksResponse,
	RecapRequest,
	RecapResponse
} from './contracts/agentApi.ts';
import { agent as examples } from './contracts/examples.ts';
import { parsePicksResponse } from './picks.ts';

export class AiDisabledError extends Error {
	constructor() {
		super('AI features are turned off.');
		this.name = 'AiDisabledError';
	}
}

export interface AgentClientDeps {
	/** The agent endpoint; empty uses the stub. */
	url: string;
	/** Resolves true only when the admin AI switch is on. */
	aiEnabled: () => Promise<boolean>;
	/** The signed-in reader's access token, or null. */
	accessToken: () => Promise<string | null>;
	fetch?: typeof fetch;
	/**
	 * Whether the stub may answer when there's no endpoint. Only on a developer's
	 * machine: the live app never shows or saves sample picks.
	 */
	allowStub?: boolean;
	/** Stub delay in ms. */
	stubDelay?: number;
	newId?: () => string;
}

export interface AgentClient {
	readonly stubbed: boolean;
	/** False when there's no agent to ask (no endpoint, and the stub isn't allowed). */
	readonly available: boolean;
	picks(req: PicksRequest, signal?: AbortSignal): Promise<PicksResponse>;
	recap(req: RecapRequest, signal?: AbortSignal): Promise<RecapResponse>;
}

const sleep = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		const t = setTimeout(resolve, ms);
		signal?.addEventListener('abort', () => {
			clearTimeout(t);
			reject(new DOMException('Aborted', 'AbortError'));
		});
	});

/** The stub's reply: the contract example with fresh ids. */
export function stubPicks(req: PicksRequest, newId: () => string): PicksResponse {
	return {
		...structuredClone(examples.picksResponse),
		setId: newId(),
		traceId: newId(),
		agentVersion: 'stub',
		message: req.trigger === 'ask' && req.ask ? `Sample picks for '${req.ask}'` : null
	};
}

export function createAgentClient(deps: AgentClientDeps): AgentClient {
	const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
	const newId = deps.newId ?? (() => crypto.randomUUID());
	const delay = deps.stubDelay ?? 800;
	const available = !!deps.url || deps.allowStub !== false;

	async function post(req: AgentRequest, signal?: AbortSignal): Promise<unknown> {
		// No agent to ask behaves like AI off: no box, no calls, nothing saved.
		if (!available || !(await deps.aiEnabled())) throw new AiDisabledError();
		if (!deps.url) {
			await sleep(delay, signal);
			return req.kind === 'picks'
				? stubPicks(req, newId)
				: { ...structuredClone(examples.recapResponse), year: req.year, traceId: newId() };
		}
		const token = await deps.accessToken();
		if (!token) throw new Error('Sign in again to get picks.');
		const res = await doFetch(deps.url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
			body: JSON.stringify(req),
			signal
		});
		if (res.status === 403) {
			const body = (await res.json().catch(() => null)) as { error?: string } | null;
			if (body?.error === 'ai_disabled') throw new AiDisabledError();
		}
		if (!res.ok) throw new Error(`Couldn't get picks right now (${res.status}).`);
		return res.json();
	}

	return {
		stubbed: !deps.url,
		available,
		picks: async (req, signal) => parsePicksResponse(await post(req, signal)),
		recap: async (req, signal) => {
			const r = (await post(req, signal)) as RecapResponse;
			if (r?.kind !== 'recap') throw new Error('The recap service sent an unexpected reply.');
			return r;
		}
	};
}
