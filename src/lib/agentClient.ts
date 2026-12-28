/**
 * Calls the picks, recap and discuss agent (contract C4), an mda deployment on
 * LangSmith, straight from the browser with the LangGraph JS SDK.
 *
 * Each request creates (or, for Ask follow-ups, reuses) a thread and waits for
 * a run of the "goodpages-agent" graph. The reader's Supabase access token goes
 * in `Authorization: Bearer` (mda's Supabase identity checks it) and in the run
 * context under `auth`, where the agent's tool code reads it (a top-level
 * context field would be copied into trace metadata). The request itself is
 * the user message, as JSON; the reply is the run's `structured_response`.
 *
 * With no agent URL, a stub answers with the contract examples, but only when
 * `allowStub` (a developer's machine). Nothing is sent while the admin AI switch
 * is off. The wired-up instance is in agent.ts; this file has no app imports,
 * and the SDK client is injected, so it can be tested.
 */
import type {
	AgentRequest,
	DiscussRequest,
	DiscussResponse,
	PicksRequest,
	PicksResponse,
	RecapRequest,
	RecapResponse
} from './contracts/agentApi.ts';
import { agent as examples } from './contracts/examples.ts';
import { parsePicksResponse } from './picks.ts';
import { parseDiscussResponse } from './discuss.ts';

export class AiDisabledError extends Error {
	constructor() {
		super('AI features are turned off.');
		this.name = 'AiDisabledError';
	}
}

/** The graph (assistant) id of the deployment. */
export const ASSISTANT_ID = 'goodpages-agent';

/**
 * What the agent's tools tell the model when Good Pages refuses because the
 * AI switch is off (goodpages-agent `tools/views.py`, `error_message`).
 */
export const AGENT_AI_OFF_TEXT = 'Good Pages AI features are turned off.';

/** The part of the LangGraph SDK client this file uses (a fake in tests). */
export interface AgentRunner {
	threads: { create(payload?: { signal?: AbortSignal }): Promise<{ thread_id: string }> };
	runs: {
		wait(
			threadId: string,
			assistantId: string,
			payload: {
				input: { messages: { role: 'user'; content: string }[] };
				context: { auth: { supabase_token: string } };
				signal?: AbortSignal;
			}
		): Promise<unknown>;
	};
}

/** Builds an SDK client for the deployment that sends the reader's token. */
export type MakeRunner = (url: string, token: string) => Promise<AgentRunner>;

/**
 * The real SDK client, loaded only when the agent is first asked. `fetch` is
 * for tests.
 *
 * Only the SDK's RunsClient is used: its ThreadsClient brings in streaming and
 * @langchain/core (about 500 KB). Creating a thread is one POST /threads,
 * made through the same SDK request code (headers, errors, no retries).
 */
export const sdkRunner =
	(fetchImpl?: typeof fetch): MakeRunner =>
	async (url, token) => {
		const { RunsClient } = await import('@langchain/langgraph-sdk/client');
		class AgentRuns extends RunsClient {
			createThread(signal?: AbortSignal) {
				return this.request<{ thread_id: string }>('/threads', {
					method: 'POST',
					json: { metadata: {} },
					signal
				});
			}
		}
		const client = new AgentRuns({
			apiUrl: url,
			// Never pick up a LangSmith key: the reader's own sign-in is the only credential.
			apiKey: null,
			defaultHeaders: { Authorization: `Bearer ${token}` },
			// A retried wait would start a second paid run; the reader can tap again instead.
			callerOptions: { maxRetries: 0, ...(fetchImpl ? { fetch: fetchImpl } : {}) }
		});
		return {
			threads: { create: (payload) => client.createThread(payload?.signal) },
			runs: {
				wait: (threadId, assistantId, payload) => client.wait(threadId, assistantId, payload)
			}
		};
	};

/**
 * A conversation with the agent: Ask follow-ups in one Add book visit share a
 * thread, so "not that one" has the earlier picks to go on. Start with
 * `{ threadId: null }`; the client fills it in.
 */
export interface AgentConversation {
	threadId: string | null;
}

export interface AgentCallOptions {
	signal?: AbortSignal;
	/** Reuse this conversation's thread (Ask). Without it, each run gets a new thread. */
	conversation?: AgentConversation;
}

export interface AgentClientDeps {
	/** The agent deployment URL; empty uses the stub (dev only) or nothing. */
	url: string;
	/** Resolves true only when the admin AI switch is on. */
	aiEnabled: () => Promise<boolean>;
	/** The signed-in reader's access token, or null. */
	accessToken: () => Promise<string | null>;
	/** Defaults to the LangGraph SDK client. */
	makeRunner?: MakeRunner;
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
	picks(req: PicksRequest, opts?: AgentCallOptions): Promise<PicksResponse>;
	recap(req: RecapRequest, opts?: AgentCallOptions): Promise<RecapResponse>;
	/**
	 * One turn of a book club discussion. Each turn is a run on a new thread:
	 * the agent reads the conversation so far from the saved discussion
	 * (get_discussions), so the thread holds nothing it needs later.
	 */
	discuss(req: DiscussRequest, opts?: AgentCallOptions): Promise<DiscussResponse>;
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

/** True when a tool in the run reported that the AI switch is off. */
export function runSawAiOff(result: unknown): boolean {
	const messages = (result as { messages?: unknown } | null)?.messages;
	if (!Array.isArray(messages)) return false;
	return messages.some((m) => {
		const msg = m as { type?: unknown; role?: unknown; content?: unknown } | null;
		const isTool = msg?.type === 'tool' || msg?.role === 'tool';
		const text = typeof msg?.content === 'string' ? msg.content : JSON.stringify(msg?.content);
		return isTool && !!text?.includes(AGENT_AI_OFF_TEXT);
	});
}

/** What a reader is told when a request fails, per feature. */
export interface ErrorTexts {
	tryAgain: string;
	signIn: string;
	/** The agent answered, but not with this feature's reply. */
	unexpected: string;
}

const TRY_AGAIN = "Couldn't get picks right now. Try again in a bit.";
const PICKS_TEXTS: ErrorTexts = {
	tryAgain: TRY_AGAIN,
	signIn: 'Sign in again to get picks.',
	unexpected: TRY_AGAIN
};

/** Discuss on an agent that doesn't support it yet answers oddly or fails: say so kindly. */
export const DISCUSS_UNAVAILABLE = "Discuss isn't available yet. Try again later.";
export const DISCUSS_TEXTS: ErrorTexts = {
	tryAgain: "Couldn't reach the book club right now. Try again in a bit.",
	signIn: 'Sign in again to discuss this book.',
	unexpected: DISCUSS_UNAVAILABLE
};

/** A message a reader can act on, for an error from the SDK or the network. */
export function friendlyError(e: unknown, texts: ErrorTexts = PICKS_TEXTS): Error {
	if ((e as Error)?.name === 'AbortError') return e as Error;
	const status = (e as { status?: unknown })?.status;
	if (status === 401 || status === 403) return new Error(texts.signIn);
	if (status === 429) return new Error('Lots of requests right now. Try again in a minute.');
	return new Error(texts.tryAgain);
}

/** The stub's discuss turn (dev only): the contract example, with questions when opening. */
export function stubDiscuss(req: DiscussRequest, newId: () => string): DiscussResponse {
	return {
		...structuredClone(examples.discussResponse),
		bookId: req.bookId,
		traceId: newId(),
		agentVersion: 'stub',
		...(req.message === null
			? {
					reply: 'A sample opening for this book. A few questions to start:',
					questions: [
						'What first drew you to this book?',
						'Which character do you find most interesting so far?',
						'What do you think the title means?'
					]
				}
			: {})
	};
}

export function createAgentClient(deps: AgentClientDeps): AgentClient {
	const makeRunner = deps.makeRunner ?? sdkRunner();
	const newId = deps.newId ?? (() => crypto.randomUUID());
	const delay = deps.stubDelay ?? 800;
	const available = !!deps.url || deps.allowStub !== false;

	/** The run's structured_response, or the stub's reply. */
	async function run(
		req: AgentRequest,
		opts: AgentCallOptions = {},
		texts: ErrorTexts = PICKS_TEXTS
	): Promise<unknown> {
		// No agent to ask behaves like AI off: no box, no calls, nothing saved.
		if (!available || !(await deps.aiEnabled())) throw new AiDisabledError();
		const { signal, conversation } = opts;
		if (!deps.url) {
			await sleep(delay, signal);
			if (req.kind === 'picks') return stubPicks(req, newId);
			if (req.kind === 'discuss') return stubDiscuss(req, newId);
			return { ...structuredClone(examples.recapResponse), year: req.year, traceId: newId() };
		}
		const token = await deps.accessToken();
		if (!token) throw new Error(texts.signIn);
		let result: unknown;
		try {
			const client = await makeRunner(deps.url, token);
			let threadId = conversation?.threadId ?? null;
			if (!threadId) {
				threadId = (await client.threads.create({ signal })).thread_id;
				if (conversation) conversation.threadId = threadId;
			}
			result = await client.runs.wait(threadId, ASSISTANT_ID, {
				input: { messages: [{ role: 'user', content: JSON.stringify(req) }] },
				context: { auth: { supabase_token: token } },
				signal
			});
		} catch (e) {
			throw friendlyError(e, texts);
		}
		if (runSawAiOff(result)) throw new AiDisabledError();
		const response = (result as { structured_response?: unknown } | null)?.structured_response;
		if (!response) throw new Error(texts.unexpected);
		return response;
	}

	return {
		stubbed: !deps.url,
		available,
		picks: async (req, opts) => parsePicksResponse(await run(req, opts)),
		// Same route as picks: RecapRequest as the message, RecapResponse as
		// structured_response. recap.ts toStoredCopy cleans it before it's saved.
		recap: async (req, opts) => {
			const r = (await run(req, opts)) as RecapResponse;
			if (r?.kind !== 'recap') throw new Error('The recap service sent an unexpected reply.');
			return r;
		},
		// A fresh thread per turn (no conversation): memory is the saved discussion.
		discuss: async (req, opts) => {
			const r = await run(req, { signal: opts?.signal }, DISCUSS_TEXTS);
			try {
				return parseDiscussResponse(r, req.bookId);
			} catch (e) {
				console.warn('discuss:', (e as Error).message);
				throw new Error(DISCUSS_UNAVAILABLE);
			}
		}
	};
}
