/**
 * Discuss: a book club conversation with the agent about one book (contract
 * C4, DiscussRequest/DiscussResponse). Pure rules shared by the app and the MCP
 * server: the request, checking the agent's reply, appending messages to the
 * saved discussion, the spoiler label and which questions to offer.
 *
 * Agent and reader text are plain text: render them as text, never as HTML.
 */
import type {
	BookKnowledge,
	DiscussMessage,
	DiscussReaction,
	DiscussRequest,
	DiscussResponse
} from './contracts/agentApi.ts';

/** reading.discussions.messages holds at most this many (a check in the table). */
export const MAX_MESSAGES = 1000;
/** The longest message a reader can send. */
export const MAX_MESSAGE_LENGTH = 2000;
/** The agent offers 3 to 5 questions; never show more than this. */
export const MAX_QUESTIONS = 5;
/** get_discussions without a bookId: each discussion trimmed to its last few messages. */
export const RECENT_MESSAGES = 6;

export type DiscussStatus = 'up_next' | 'reading' | 'finished' | 'abandoned';

/**
 * The progress Discuss keeps to: 0 before starting (Up next), 100 when
 * finished, else the latest logged percent (rounded, 0 to 100). Abandoned books
 * stop where the reader stopped.
 */
export function discussPercent(status: DiscussStatus, current: number): number {
	if (status === 'up_next') return 0;
	if (status === 'finished') return 100;
	if (!Number.isFinite(current)) return 0;
	return Math.min(100, Math.max(0, Math.round(current)));
}

/** The spoiler line above the conversation. */
export function spoilerLabel(percent: number): string {
	if (percent <= 0) return "No spoilers: you haven't started";
	if (percent >= 100) return 'Whole book';
	return `Spoiler-free up to ${Math.round(percent)}%`;
}

/** Shown when the agent says it doesn't know the book in detail. */
export const GROUNDED_NOTE =
	"I don't know this book in detail, so I'm going by its description and your thoughts.";

/**
 * The request for the next turn. With no saved messages and nothing typed, it
 * opens the discussion (message null: the agent starts with book club
 * questions). With saved messages, message null is a check-in (`checkIn`: the
 * reader has read further since the last reply). Otherwise the reader's text
 * is required.
 */
export function discussRequest(
	bookId: string,
	saved: DiscussMessage[],
	text: string | null,
	{ checkIn = false }: { checkIn?: boolean } = {}
): DiscussRequest {
	const message = text?.trim() ?? '';
	if (!message) {
		if (saved.length && !checkIn) throw new Error('Write something first.');
		return { kind: 'discuss', bookId, message: null };
	}
	if (message.length > MAX_MESSAGE_LENGTH)
		throw new Error(`Keep it under ${MAX_MESSAGE_LENGTH} characters.`);
	return { kind: 'discuss', bookId, message };
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const KNOWLEDGE: BookKnowledge[] = ['well', 'some', 'none'];

/** Clean question strings: trimmed, non-empty, unique, at most MAX_QUESTIONS. */
export function cleanQuestions(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const out: string[] = [];
	for (const q of raw) {
		const t = isStr(q) ? q.trim() : '';
		if (t && !out.includes(t)) out.push(t);
	}
	return out.slice(0, MAX_QUESTIONS);
}

/** Checks the agent's structured_response; throws on anything that isn't a discuss reply. */
export function parseDiscussResponse(json: unknown, bookId: string): DiscussResponse {
	const r = json as Partial<DiscussResponse> | null;
	const bad = (why: string): never => {
		throw new Error(`The discuss service sent an unexpected reply (${why}).`);
	};
	if (!r || r.kind !== 'discuss') bad('kind');
	if (r!.bookId !== bookId) bad('book');
	if (!isStr(r!.traceId) || !isStr(r!.agentVersion)) bad('ids');
	if (!isStr(r!.reply) || !r!.reply.trim()) bad('reply');
	const pct = Number(r!.spoilerLimitPercent);
	if (!Number.isFinite(pct)) bad('spoilerLimitPercent');
	const knowledge = KNOWLEDGE.includes(r!.knowledge as BookKnowledge)
		? (r!.knowledge as BookKnowledge)
		: 'none';
	return {
		kind: 'discuss',
		bookId,
		traceId: r!.traceId!,
		agentVersion: r!.agentVersion!,
		reply: r!.reply!.trim(),
		questions: cleanQuestions(r!.questions),
		knowledge,
		// Not knowing the book well always means grounded, whatever the flag says.
		grounded: r!.grounded === true || knowledge !== 'well',
		spoilerLimitPercent: Math.min(100, Math.max(0, Math.round(pct)))
	};
}

const isReaction = (v: unknown): v is DiscussReaction => v === 'up' || v === 'down';

/**
 * Saved messages (reading.discussions.messages), keeping only well-formed
 * ones. On agent messages, questions, traceId, spoilerLimitPercent (an integer
 * 0 to 100), grounded (a boolean) and reaction ('up' or 'down') are kept when
 * valid and dropped otherwise. Reader messages keep none of them.
 */
export function parseMessages(raw: unknown): DiscussMessage[] {
	if (!Array.isArray(raw)) return [];
	const out: DiscussMessage[] = [];
	for (const m of raw) {
		const x = m as Partial<DiscussMessage> | null;
		if (!x || (x.role !== 'reader' && x.role !== 'agent')) continue;
		if (!isStr(x.text) || !x.text.trim() || !isStr(x.at)) continue;
		const msg: DiscussMessage = { role: x.role, text: x.text, at: x.at };
		const questions = cleanQuestions(x.questions);
		if (x.role === 'agent' && questions.length) msg.questions = questions;
		if (x.role === 'agent' && isStr(x.traceId) && x.traceId) msg.traceId = x.traceId;
		const pct = x.spoilerLimitPercent;
		if (x.role === 'agent' && Number.isInteger(pct) && pct! >= 0 && pct! <= 100)
			msg.spoilerLimitPercent = pct;
		if (x.role === 'agent' && typeof x.grounded === 'boolean') msg.grounded = x.grounded;
		if (x.role === 'agent' && isReaction(x.reaction)) msg.reaction = x.reaction;
		out.push(msg);
	}
	return out;
}

/**
 * The saved discussion after one turn: the reader's message (none when the
 * agent opened or checked in) and the agent's reply with its questions, trace
 * id, spoiler limit and grounded flag. The
 * oldest messages drop off past MAX_MESSAGES.
 */
export function appendTurn(
	saved: DiscussMessage[],
	readerText: string | null,
	res: DiscussResponse,
	now: Date = new Date()
): DiscussMessage[] {
	const at = now.toISOString();
	const next = [...saved];
	if (readerText) next.push({ role: 'reader', text: readerText, at });
	const agent: DiscussMessage = { role: 'agent', text: res.reply, at, traceId: res.traceId };
	if (res.questions.length) agent.questions = res.questions;
	agent.spoilerLimitPercent = res.spoilerLimitPercent;
	agent.grounded = res.grounded;
	next.push(agent);
	return next.slice(-MAX_MESSAGES);
}

/**
 * Questions to offer under the conversation: those of the agent's latest
 * message, while the reader hasn't answered it yet.
 */
export function openQuestions(messages: DiscussMessage[]): string[] {
	const last = messages.at(-1);
	return last?.role === 'agent' ? (last.questions ?? []) : [];
}

/** The agent's latest message, if any. */
export const latestAgentMessage = (messages: DiscussMessage[]): DiscussMessage | undefined =>
	messages.findLast((m) => m.role === 'agent');

/** 0 not started, 1 reading, 2 whole book. */
const stage = (percent: number) => (percent <= 0 ? 0 : percent >= 100 ? 2 : 1);

/** How far past the last reply's spoiler limit the reader must be for a check-in. */
export const CHECK_IN_STEP = 10;

/**
 * Reopening a saved discussion: should the app ask the agent to check in
 * (message null)? Only when the agent's latest message saved its spoiler limit
 * (older saves didn't) and the reader's progress (discussPercent) has moved past
 * it by a meaningful step: into a new stage (started, or finished) or
 * CHECK_IN_STEP points or more.
 */
export function shouldCheckIn(messages: DiscussMessage[], currentPercent: number): boolean {
	const limit = latestAgentMessage(messages)?.spoilerLimitPercent;
	if (typeof limit !== 'number' || !Number.isFinite(currentPercent)) return false;
	if (currentPercent <= limit) return false;
	return stage(currentPercent) > stage(limit) || currentPercent - limit >= CHECK_IN_STEP;
}

/** The last `n` messages (get_discussions across books). */
export const lastMessages = (messages: DiscussMessage[], n = RECENT_MESSAGES) =>
	n > 0 ? messages.slice(-n) : [];

/** Tapping 👍 or 👎: the tapped reaction, or none when it was already chosen (tap again clears). */
export const toggleReaction = (
	current: DiscussReaction | undefined,
	tapped: DiscussReaction
): DiscussReaction | null => (current === tapped ? null : tapped);

/**
 * The messages with the agent message at `index` reacted to (`reaction`, or
 * null to clear it). A new list; the others are untouched. Anything but an
 * agent message at that index leaves the list as it was.
 */
export function setReaction(
	messages: DiscussMessage[],
	index: number,
	reaction: DiscussReaction | null
): DiscussMessage[] {
	const m = messages[index];
	if (!m || m.role !== 'agent') return messages;
	const next = { ...m };
	if (reaction) next.reaction = reaction;
	else delete next.reaction;
	return messages.map((x, i) => (i === index ? next : x));
}
