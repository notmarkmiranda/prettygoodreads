/**
 * Streamed progress for a picks run (contract C4 `PicksProgressEvent`): the
 * agent sends a step on the LangGraph "custom" stream mode as it reads the
 * library, searches and checks picks. This file validates those events, turns
 * them into the step list the picks box shows, and, for admins, gathers the
 * model's own words from "messages-tuple" chunks. Titles and reasons come from
 * Open Library and the agent: plain text only, never HTML.
 */
import type { PicksProgressEvent, PicksProgressStep } from './contracts/agentApi.ts';

const STEPS: readonly PicksProgressStep[] = ['history', 'search', 'check', 'done'];
/** Longest line kept from the agent (titles and reasons are untrusted). */
export const MAX_PROGRESS_TEXT = 300;
/** At most this many rejected titles per check step. */
export const MAX_REJECTED = 10;

const clean = (v: unknown, max = MAX_PROGRESS_TEXT): string | null => {
	if (typeof v !== 'string') return null;
	const s = v.replace(/\s+/g, ' ').trim();
	if (!s) return null;
	return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * A `custom` stream chunk as a PicksProgressEvent, or null when it isn't one.
 * Unknown fields are dropped; malformed rejected entries are dropped without
 * dropping the step.
 */
export function parseProgressEvent(data: unknown): PicksProgressEvent | null {
	if (!data || typeof data !== 'object') return null;
	const d = data as Record<string, unknown>;
	if (d.type !== 'picks_progress') return null;
	if (!STEPS.includes(d.step as PicksProgressStep)) return null;
	const text = clean(d.text);
	if (!text || typeof d.at !== 'string') return null;
	const event: PicksProgressEvent = {
		type: 'picks_progress',
		step: d.step as PicksProgressStep,
		text,
		at: d.at
	};
	if (Array.isArray(d.rejected)) {
		const rejected = d.rejected
			.map((r) => {
				const title = clean((r as { title?: unknown } | null)?.title);
				const reason = clean((r as { reason?: unknown } | null)?.reason);
				return title && reason ? { title, reason } : null;
			})
			.filter((r): r is { title: string; reason: string } => !!r)
			.slice(0, MAX_REJECTED);
		if (rejected.length) event.rejected = rejected;
	}
	if (typeof d.passed === 'number' && Number.isInteger(d.passed) && d.passed >= 0)
		event.passed = d.passed;
	return event;
}

/** "Mistborn — not by Brandon Sanderson". */
export const rejectedLine = (r: { title: string; reason: string }): string =>
	`${r.title} — ${r.reason}`;

/** One row of the step list. */
export interface DisplayStep {
	key: string;
	step: PicksProgressStep;
	text: string;
	/** check steps: the rejected-title lines, in order. */
	rejected: string[];
	/** Finished (✓) or still working (spinner). */
	finished: boolean;
}

/**
 * The step list for a run: duplicates dropped (the same step, text and time),
 * in time order (arrival order for ties or unreadable times), with "done"
 * always last. Every step but the newest is finished; the newest is finished
 * too once the run is (`running` false) or it's the "done" step.
 */
export function progressSteps(events: PicksProgressEvent[], running = true): DisplayStep[] {
	const seen = new Set<string>();
	const unique: { e: PicksProgressEvent; i: number; key: string }[] = [];
	events.forEach((e, i) => {
		const key = `${e.step}|${e.at}|${e.text}`;
		if (seen.has(key)) return;
		seen.add(key);
		unique.push({ e, i, key });
	});
	const time = (e: PicksProgressEvent) => {
		const t = Date.parse(e.at);
		return Number.isNaN(t) ? null : t;
	};
	unique.sort((a, b) => {
		const doneA = a.e.step === 'done' ? 1 : 0;
		const doneB = b.e.step === 'done' ? 1 : 0;
		if (doneA !== doneB) return doneA - doneB;
		const ta = time(a.e);
		const tb = time(b.e);
		if (ta !== null && tb !== null && ta !== tb) return ta - tb;
		return a.i - b.i;
	});
	return unique.map(({ e, key }, n) => ({
		key,
		step: e.step,
		text: e.text,
		rejected: (e.rejected ?? []).map(rejectedLine),
		finished: !running || e.step === 'done' || n < unique.length - 1
	}));
}

/** One model message's words, for the admin "Show reasoning" view. */
export interface ReasoningPart {
	id: string;
	text: string;
}

/** The plain words in a message's content: text and thinking blocks, never tool calls. */
export function messageText(content: unknown): string {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return '';
	return content
		.map((b) => {
			if (typeof b === 'string') return b;
			const block = b as {
				type?: unknown;
				text?: unknown;
				thinking?: unknown;
				reasoning?: unknown;
			};
			if (block?.type === 'text' && typeof block.text === 'string') return block.text;
			if (block?.type === 'thinking' && typeof block.thinking === 'string') return block.thinking;
			if (block?.type === 'reasoning' && typeof block.reasoning === 'string')
				return block.reasoning;
			return '';
		})
		.join('');
}

/** Most reasoning text kept per run (a long run shouldn't grow without end). */
export const MAX_REASONING = 20_000;

/**
 * Adds one "messages-tuple" chunk (`[message, metadata]`, or the message
 * alone) to the reasoning so far. Only AI messages count: a streamed piece
 * (`AIMessageChunk`) adds to its message's text, a whole message (`ai`)
 * replaces it. Tool calls, tool results, human and system messages are
 * ignored. Returns the same array when nothing changed.
 */
export function addReasoningChunk(parts: ReasoningPart[], chunk: unknown): ReasoningPart[] {
	const msg = (Array.isArray(chunk) ? chunk[0] : chunk) as {
		type?: unknown;
		id?: unknown;
		content?: unknown;
	} | null;
	if (!msg || typeof msg !== 'object') return parts;
	const whole = msg.type === 'ai';
	if (!whole && msg.type !== 'AIMessageChunk') return parts;
	const text = messageText(msg.content);
	if (!text) return parts;
	const id = typeof msg.id === 'string' && msg.id ? msg.id : null;
	// A piece without an id belongs to the message being streamed (the last one).
	const at = id ? parts.findIndex((p) => p.id === id) : whole ? -1 : parts.length - 1;
	if (!whole && parts.reduce((n, p) => n + p.text.length, 0) >= MAX_REASONING) return parts;
	if (at < 0) return [...parts, { id: id ?? `message-${parts.length + 1}`, text }];
	const next = parts.slice();
	next[at] = { id: parts[at].id, text: whole ? text : parts[at].text + text };
	return next;
}

/** The reasoning as one block of text, messages separated by a blank line. */
export const reasoningText = (parts: ReasoningPart[]): string =>
	parts
		.map((p) => p.text.trim())
		.filter(Boolean)
		.join('\n\n');

/** The admin "Show reasoning" choice, kept on this device. */
export const SHOW_REASONING_KEY = 'goodpages.showReasoning';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const storage = (): Storage | null => {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
};

export function loadShowReasoning(store: Storage | null = storage()): boolean {
	try {
		return store?.getItem(SHOW_REASONING_KEY) === '1';
	} catch {
		return false;
	}
}

export function saveShowReasoning(on: boolean, store: Storage | null = storage()): void {
	try {
		store?.setItem(SHOW_REASONING_KEY, on ? '1' : '0');
	} catch {
		// Private mode or storage full: the choice lasts this session only.
	}
}
