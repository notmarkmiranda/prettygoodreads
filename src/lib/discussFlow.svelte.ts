/**
 * Discuss's shared state and actions, one conversation per book. Kept outside
 * the screen so a reply that arrives after the reader has left is still saved
 * and shown when they come back. Rules in discuss.ts; reads and writes in
 * data.ts; the agent call in agent.ts. Nothing here runs while the admin AI
 * switch is off or during View as.
 */
import type { DiscussMessage } from './contracts/agentApi.ts';
import { agentClient, AiDisabledError } from './agent.ts';
import { appSettings, loadAppSettings } from './appSettings.svelte.ts';
import { getDiscussion, saveDiscussion } from './data.ts';
import { appendTurn, discussRequest } from './discuss.ts';
import { viewing } from './viewAs.svelte.ts';

export interface DiscussState {
	/** Saved messages, oldest first. */
	messages: DiscussMessage[];
	loaded: boolean;
	/** Waiting for the agent (one turn at a time). */
	thinking: boolean;
	/** The reader's message being answered now (null while the agent opens). */
	pending: string | null;
	error: string;
	/** Text to put back in the box after a failed send. */
	draft: string;
	/** From the latest reply in this session; null until there is one. */
	spoilerLimit: number | null;
	grounded: boolean;
}

export const discussions = $state<Record<string, DiscussState>>({});

/** AI on, an agent to ask, and not viewing someone's library. Call after loadAppSettings(). */
export const discussAvailable = (): boolean =>
	appSettings.ai_enabled && agentClient.available && !viewing();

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
 * another device added some), and with none yet, ask the agent to open with
 * book club questions.
 */
export async function openDiscussion(bookId: string): Promise<void> {
	await loadAppSettings();
	if (!discussAvailable()) return;
	const s = stateFor(bookId);
	if (s.thinking) return;
	try {
		s.messages = await getDiscussion(bookId);
		s.loaded = true;
	} catch (e) {
		s.error = (e as Error).message;
		return;
	}
	if (!s.messages.length) await sendMessage(bookId, null);
}

/**
 * One turn: send the reader's text (null opens the discussion), then save the
 * reader message and the reply. A second send while one is running is ignored.
 */
export async function sendMessage(bookId: string, text: string | null): Promise<void> {
	const s = stateFor(bookId);
	if (s.thinking) return;
	s.error = '';
	let req;
	try {
		req = discussRequest(bookId, s.messages, text);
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
			await saveDiscussion(bookId, next);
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
