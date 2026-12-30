/**
 * Discuss's shared state and actions, one conversation per book. Kept outside
 * the screen so a reply that arrives after the reader has left is still saved
 * and shown when they come back. Rules in discuss.ts; reads and writes in
 * data.ts; the agent call in agent.ts. Nothing here runs while the admin AI
 * switch is off or during View as.
 */
import type { DiscussMessage, DiscussReaction } from './contracts/agentApi.ts';
import { agentClient, AiDisabledError } from './agent.ts';
import { appSettings, loadAppSettings } from './appSettings.svelte.ts';
import { getDiscussion, saveDiscussion } from './data.ts';
import {
	appendTurn,
	discussRequest,
	latestAgentMessage,
	setReaction,
	shouldCheckIn,
	toggleReaction
} from './discuss.ts';
import { viewing } from './viewAs.svelte.ts';

export interface DiscussState {
	/** Saved messages, oldest first. */
	messages: DiscussMessage[];
	loaded: boolean;
	/** Waiting for the agent (one turn at a time). */
	thinking: boolean;
	/** The reader's message being answered now (null while the agent opens or checks in). */
	pending: string | null;
	error: string;
	/** Text to put back in the box after a failed send. */
	draft: string;
	/** From the latest reply in this session; null until there is one. */
	spoilerLimit: number | null;
	/** The agent's latest message was grounded (from this session's reply or the saved one). */
	grounded: boolean;
}

export const discussions = $state<Record<string, DiscussState>>({});

/** AI on, an agent to ask, and not viewing someone's library. Call after loadAppSettings(). */
export const discussAvailable = (): boolean =>
	appSettings.ai_enabled && agentClient.available && !viewing();

/** Each book's latest save, so saves run one after another (not reactive). */
const saving: Record<string, Promise<unknown>> = {};

/**
 * Save the book's conversation as it is when this save's turn comes, after any
 * save already running, so a slower earlier save can't overwrite a newer one
 * (a reply and a reaction saved close together).
 */
function queueSave(bookId: string): Promise<void> {
	const run = (saving[bookId] ?? Promise.resolve())
		.catch(() => {})
		.then(() => saveDiscussion(bookId, $state.snapshot(stateFor(bookId).messages)));
	saving[bookId] = run;
	return run;
}

function stateFor(bookId: string): DiscussState {
	discussions[bookId] ??= {
		messages: [],
		loaded: false,
		thinking: false,
		pending: null,
		error: '',
		draft: '',
		spoilerLimit: null,
		grounded: false
	};
	return discussions[bookId];
}

/**
 * Open a book's discussion: read the saved messages (fresh each time, in case
 * another device added some). With none yet, ask the agent to open with book
 * club questions; when the reader has read well past the last reply's spoiler
 * limit (`currentPercent`, from discussPercent; shouldCheckIn), ask it to check
 * in, once per call (one visit).
 */
export async function openDiscussion(bookId: string, currentPercent?: number): Promise<void> {
	await loadAppSettings();
	if (!discussAvailable()) return;
	const s = stateFor(bookId);
	if (s.thinking) return;
	try {
		s.messages = await getDiscussion(bookId);
		s.loaded = true;
		s.grounded = latestAgentMessage(s.messages)?.grounded === true;
	} catch (e) {
		s.error = (e as Error).message;
		return;
	}
	if (!s.messages.length) await sendMessage(bookId, null);
	else if (currentPercent !== undefined && shouldCheckIn(s.messages, currentPercent))
		await sendMessage(bookId, null, { checkIn: true });
}

/**
 * One turn: send the reader's text (null opens the discussion, or with
 * `checkIn` asks for a check-in), then save the reader message and the reply.
 * A second send while one is running is ignored.
 */
export async function sendMessage(
	bookId: string,
	text: string | null,
	opts: { checkIn?: boolean } = {}
): Promise<void> {
	const s = stateFor(bookId);
	if (s.thinking) return;
	s.error = '';
	let req;
	try {
		req = discussRequest(bookId, s.messages, text, opts);
	} catch (e) {
		s.error = (e as Error).message;
		return;
	}
	s.thinking = true;
	s.pending = req.message;
	s.draft = '';
	try {
		const res = await agentClient.discuss(req);
		const next = appendTurn(s.messages, req.message, res);
		// Shown even if saving fails; the next save writes the whole conversation again.
		s.messages = next;
		s.spoilerLimit = res.spoilerLimitPercent;
		s.grounded = res.grounded;
		try {
			await queueSave(bookId);
		} catch (e) {
			s.error = `Couldn't save this conversation: ${(e as Error).message}`;
		}
	} catch (e) {
		if (e instanceof AiDisabledError) {
			appSettings.ai_enabled = false;
			s.error = 'Discuss is turned off right now.';
		} else {
			s.error = (e as Error).message;
			s.draft = req.message ?? '';
		}
	} finally {
		s.thinking = false;
		s.pending = null;
	}
}

/**
 * 👍 or 👎 on the agent message at `index` (tap the chosen one again to clear
 * it). Shown at once and saved with the conversation; if saving fails, that
 * message's reaction goes back to what it was and a small error shows. Never
 * waits on, or blocks, a turn in progress.
 */
export async function reactToMessage(
	bookId: string,
	index: number,
	tapped: DiscussReaction
): Promise<void> {
	if (viewing()) return;
	const s = stateFor(bookId);
	const m = s.messages[index];
	if (!m || m.role !== 'agent') return;
	const before = m.reaction ?? null;
	s.messages = setReaction(s.messages, index, toggleReaction(m.reaction, tapped));
	try {
		await queueSave(bookId);
	} catch (e) {
		// Find the message again: a reply may have arrived (and old ones dropped off) meanwhile.
		const j = s.messages.findIndex(
			(x) => x.role === 'agent' && x.at === m.at && x.traceId === m.traceId && x.text === m.text
		);
		if (j >= 0) s.messages = setReaction(s.messages, j, before);
		s.error = `Couldn't save your reaction: ${(e as Error).message}`;
	}
}
