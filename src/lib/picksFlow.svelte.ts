/**
 * The picks box's shared state and actions (Home, Add book, and the log flow
 * after a finish all show the same current set). Timing rules are in
 * picks.ts; reads and writes in data.ts; the agent call in agent.ts.
 * Nothing here runs while the admin AI switch is off or during View as.
 */
import type { PicksProgressEvent, PickTrigger } from './contracts/agentApi.ts';
import type { ReasoningPart } from './picksProgress.ts';
import { loadSettings, settings } from './settings.svelte.ts';
import { agentClient, AiDisabledError, type AgentConversation } from './agent.ts';
import { appSettings, loadAppSettings } from './appSettings.svelte.ts';
import {
	addPickToUpNext,
	listPicks,
	listUnreportedOutcomes,
	markFeedbackSent,
	pickChangeSignals,
	savePickSet,
	setPickOutcome,
	setPickSetReaction,
	type Book
} from './data.ts';
import {
	currentSet,
	openPicks,
	outcomesFor,
	triggerOnOpen,
	visiblePicks,
	type SavedPick
} from './picks.ts';
import { viewing } from './viewAs.svelte.ts';

export const picks = $state<{
	/** The current set's picks still waiting for an answer, in order. */
	shown: SavedPick[];
	/** Asking the agent now. */
	loading: boolean;
	error: string;
	/** The agent's line back for the last Ask. */
	message: string | null;
	/** What the last request was for. */
	trigger: PickTrigger | null;
	/** Steps the last request streamed (kept for this session, never saved). */
	progress: PicksProgressEvent[];
	/** Admins: the model's words during the last request. */
	reasoning: ReasoningPart[];
	/** The set the last request's steps belong to, once it arrived. */
	progressSetId: string | null;
}>({
	shown: [],
	loading: false,
	error: '',
	message: null,
	trigger: null,
	progress: [],
	reasoning: [],
	progressSetId: null
});

/** AI on and not viewing someone's library. Call after loadAppSettings(). */
export const picksAvailable = (): boolean =>
	appSettings.ai_enabled && agentClient.available && !viewing();

const show = (rows: SavedPick[]) =>
	(picks.shown = visiblePicks(rows, new Date(), appSettings.pick_cooldown_days));

let openChecked = false;
// Ask follow-ups in one Add book visit share a thread on the agent.
let askConversation: AgentConversation = { threadId: null };

/** A fresh Ask conversation (each time Add book opens). */
export function startAskSession(): void {
	askConversation = { threadId: null };
}

// One agent request at a time (Home's open check and a finish can overlap).
let queue: Promise<unknown> = Promise.resolve();

/**
 * Show the current set, and on the first call of a session apply the open
 * rules (weekly / swap). Safe to call from every screen that shows the box.
 */
export async function showPicks(): Promise<void> {
	await loadAppSettings();
	if (!picksAvailable()) {
		picks.shown = [];
		return;
	}
	try {
		const rows = await listPicks();
		show(rows);
		if (openChecked) return;
		openChecked = true;
		const trigger = triggerOnOpen(rows, await pickChangeSignals(), appSettings, new Date());
		if (trigger) await requestPicks(trigger);
	} catch (e) {
		picks.error = (e as Error).message;
	}
}

/**
 * Ask the agent for a new set: sends unreported outcomes, saves the set, marks
 * the outcomes sent, and retires the previous set's unanswered picks (swapped).
 */
export function requestPicks(
	trigger: PickTrigger,
	opts: { finishedBookId?: string; ask?: string } = {}
): Promise<void> {
	const run = async () => {
		await Promise.all([loadAppSettings(), loadSettings()]);
		if (!picksAvailable()) return;
		picks.loading = true;
		picks.error = '';
		picks.trigger = trigger;
		picks.message = null;
		picks.progress = [];
		picks.reasoning = [];
		picks.progressSetId = null;
		try {
			const [rows, unreported] = await Promise.all([listPicks(), listUnreportedOutcomes()]);
			const byId = new Map([...rows, ...unreported].map((r) => [r.id, r]));
			const outcomes = outcomesFor(trigger, [...byId.values()]);
			const previous = openPicks(currentSet(rows)).map((p) => p.id);
			const res = await agentClient.picks(
				{
					kind: 'picks',
					trigger,
					...(opts.finishedBookId ? { finishedBookId: opts.finishedBookId } : {}),
					...(opts.ask ? { ask: opts.ask } : {}),
					outcomes
				},
				{
					...(trigger === 'ask' ? { conversation: askConversation } : {}),
					onProgress: (e) => (picks.progress = [...picks.progress, e]),
					// The model's words stream for admins only (the "Show reasoning" toggle).
					...(settings.isAdmin ? { onReasoning: (r) => (picks.reasoning = r) } : {})
				}
			);
			if (res.picks.length) picks.progressSetId = res.setId;
			await markFeedbackSent(unreported.map((r) => r.id));
			if (res.picks.length) await savePickSet(res, trigger);
			// A swap was reported with this request; a replacement goes with the next one.
			if (res.picks.length || trigger === 'swap')
				await setPickOutcome(previous, 'swapped', { reported: trigger === 'swap' });
			picks.message = res.message ?? (res.picks.length ? null : 'No picks this time.');
			show(await listPicks());
		} catch (e) {
			if (e instanceof AiDisabledError) {
				appSettings.ai_enabled = false;
				picks.shown = [];
			} else picks.error = (e as Error).message;
		} finally {
			picks.loading = false;
		}
	};
	const next = queue.then(run, run);
	queue = next;
	return next;
}

const drop = (pick: SavedPick) => (picks.shown = picks.shown.filter((p) => p.id !== pick.id));

/** Add to Up next (bottom). The slot stays empty until the next set. */
export async function addPick(pick: SavedPick): Promise<Book> {
	const book = await addPickToUpNext(pick);
	drop(pick);
	return book;
}

/** Skip: never suggested again. */
export async function skipPick(pick: SavedPick): Promise<void> {
	await setPickOutcome([pick.id], 'skipped');
	drop(pick);
}

/** The X on Home: hide the box until the next new set. */
export async function dismissPicks(): Promise<void> {
	const ids = picks.shown.map((p) => p.id);
	await setPickOutcome(ids, 'dismissed');
	picks.shown = [];
}

/** Thumbs on the current set ("Good picks?"); tapping the same one again clears it. */
export async function reactToSet(reaction: 'up' | 'down'): Promise<void> {
	const setId = picks.shown[0]?.set_id;
	if (!setId) return;
	const next = picks.shown[0].set_reaction === reaction ? null : reaction;
	await setPickSetReaction(setId, next);
	picks.shown = picks.shown.map((p) => ({ ...p, set_reaction: next }));
}
