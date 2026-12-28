/**
 * The AI side of "Your Year in Pages", as pure functions: when to build the
 * current year's recap, what of the agent's reply (contract C4) is saved, which
 * copy each card shows, and the per-card reactions. The reads and writes are
 * in recapData.ts; the flow that ties them together is recapFlow.svelte.ts.
 *
 * The current year's recap is built once, after the cutoff day, and then
 * frozen with its facts (reading.year_recaps; a trigger refuses changes once
 * it's ready). A failed agent run saves it ready with no AI copy, so it
 * freezes with template copy.
 */
import type { ISODate } from './progress.ts';
import type { RecapCard, RecapResponse } from './contracts/agentApi.ts';
import { CARD_IDS, type CardId } from './contracts/yearFacts.ts';
import type { CardCopy } from './yearCards.ts';

export type RecapStatus = 'building' | 'ready' | 'failed';

/** The parts of a reading.year_recaps row the app decides with. */
export interface RecapRow {
	status: RecapStatus;
	created_at: string;
	/** The saved RecapResponse (see toStoredCopy); null: template copy. */
	copy?: unknown;
}

/** A 'building' row older than this was left by a closed app: build again. */
export const STALE_BUILD_MINUTES = 10;

/** An agent line longer than this isn't a card line; the template shows instead. */
export const MAX_LINE = 400;

const isCardId = (v: unknown): v is CardId => CARD_IDS.includes(v as CardId);

/** "Yes, build it now": a new row, or taking over a stale one. */
export type BuildAction = 'insert' | 'retry' | null;

export interface BuildInput {
	year: number;
	today: ISODate;
	/** The admin's cutoff date for this year (app_settings, Dec 22 by default). */
	cutoff: ISODate;
	/** The AI switch is on and there's an agent to ask. */
	aiOn: boolean;
	/** View as is read-only. */
	viewing: boolean;
	/** This year's saved row, if any. */
	row: RecapRow | null;
	now?: Date;
}

/**
 * Whether to build this year's recap now. Only the current year, only after
 * the cutoff day has ended (so the facts are final), only with AI on, never
 * while viewing someone. A ready recap is never rebuilt; a 'building' or
 * 'failed' row is taken over once it's older than STALE_BUILD_MINUTES.
 */
export function shouldBuildRecap(i: BuildInput): BuildAction {
	if (!i.aiOn || i.viewing) return null;
	if (Number(i.today.slice(0, 4)) !== i.year) return null;
	if (i.today <= i.cutoff) return null;
	if (!i.row) return 'insert';
	if (i.row.status === 'ready') return null;
	const started = Date.parse(i.row.created_at);
	const now = (i.now ?? new Date()).getTime();
	if (!Number.isFinite(started) || now - started >= STALE_BUILD_MINUTES * 60_000) return 'retry';
	return null;
}

/**
 * Whether Home's "Your <year> in Pages is ready" banner may show. With AI on,
 * the current year waits for its recap to be ready; past years and AI off use
 * template copy, which is ready at once.
 */
export function recapBannerReady(
	year: number,
	today: ISODate,
	aiOn: boolean,
	status: RecapStatus | null | undefined
): boolean {
	if (!aiOn || Number(today.slice(0, 4)) !== year) return true;
	return status === 'ready';
}

function cleanLine(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const s = v.replace(/\s+/g, ' ').trim();
	return s && s.length <= MAX_LINE ? s : null;
}

/** A valid card order: known ids once each, any missing ones added at the end. */
export function cardOrder(order: unknown): CardId[] | null {
	if (!Array.isArray(order)) return null;
	const seen = [...new Set(order.filter(isCardId))];
	if (!seen.length) return null;
	return [...seen, ...CARD_IDS.filter((id) => !seen.includes(id))];
}

/**
 * The agent's reply as it's saved in year_recaps.copy (and read back): only
 * known cards with a usable line, a reader type description, a valid order.
 * Null when nothing usable is left.
 */
export function toStoredCopy(r: unknown, year: number): RecapResponse | null {
	const res = r as Partial<RecapResponse> | null;
	if (!res || typeof res !== 'object' || res.kind !== 'recap') return null;
	if (res.year !== undefined && res.year !== year) return null;
	const cards: Partial<Record<CardId, RecapCard>> = {};
	for (const [id, c] of Object.entries(res.cards ?? {})) {
		const line = cleanLine((c as RecapCard | null)?.line);
		if (isCardId(id) && line)
			cards[id] = { line, passedFactCheck: (c as RecapCard).passedFactCheck === true };
	}
	const rt = res.readerType;
	const description = cleanLine(rt?.description);
	const name = typeof rt?.name === 'string' ? rt.name.trim() : '';
	const readerType = description ? { name, description } : null;
	if (!Object.keys(cards).length && !readerType) return null;
	return {
		kind: 'recap',
		year,
		traceId: typeof res.traceId === 'string' ? res.traceId : '',
		agentVersion: typeof res.agentVersion === 'string' ? res.agentVersion : '',
		cards,
		readerType,
		order: cardOrder(res.order)
	};
}

/**
 * The cards with the AI's lines where they passed the fact check; every other
 * card keeps its template line. The reader type card uses its own line if it
 * passed, else the AI's description; its name stays the rules-based one. An AI
 * line replaces the template's second sentence too (except the intro's "Tap
 * to go through it"), since it says everything itself.
 */
export function applyRecapCopy(cards: CardCopy[], copy: RecapResponse | null): CardCopy[] {
	if (!copy) return cards;
	const out = cards.map((c) => {
		const ai = copy.cards[c.id];
		let line = ai?.passedFactCheck ? ai.line : null;
		if (!line && c.id === 'readerType') line = copy.readerType?.description ?? null;
		if (!line) return c;
		return { ...c, line, detail: c.id === 'intro' ? c.detail : undefined };
	});
	if (!copy.order) return out;
	const rank = new Map(copy.order.map((id, i) => [id, i]));
	return out.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}

export type CopyMode = 'ai' | 'template';

/**
 * Which copy the year page shows. AI copy needs the switch on and a saved
 * copy; the admin can ask for template copy with ?copy=template to compare.
 */
export function copyMode(opts: {
	aiOn: boolean;
	hasCopy: boolean;
	isAdmin: boolean;
	param: string | null;
}): CopyMode {
	if (!opts.aiOn || !opts.hasCopy) return 'template';
	return opts.isAdmin && opts.param === 'template' ? 'template' : 'ai';
}

// Per-card reactions and shares (reading.recap_card_feedback).

export type Reaction = 'up' | 'down';

export interface CardFeedback {
	reaction: Reaction | null;
	shares: number;
}

export type RecapFeedback = Partial<Record<CardId, CardFeedback>>;

/** Rows from recap_card_feedback to a map by card (unknown cards ignored). */
export function mergeFeedback(
	rows: { card: unknown; reaction: unknown; shares: unknown }[]
): RecapFeedback {
	const out: RecapFeedback = {};
	for (const r of rows) {
		if (!isCardId(r.card)) continue;
		const shares = Number(r.shares);
		out[r.card] = {
			reaction: r.reaction === 'up' || r.reaction === 'down' ? r.reaction : null,
			shares: Number.isFinite(shares) && shares > 0 ? Math.trunc(shares) : 0
		};
	}
	return out;
}

/** Tapping the reaction a card already has clears it. */
export function toggleReaction(current: Reaction | null | undefined, tapped: Reaction) {
	return current === tapped ? null : tapped;
}

/** The feedback after a reaction tap or a share. */
export function withFeedback(
	f: RecapFeedback,
	card: CardId,
	change: { reaction: Reaction | null } | { share: true }
): RecapFeedback {
	const cur = f[card] ?? { reaction: null, shares: 0 };
	const next =
		'share' in change ? { ...cur, shares: cur.shares + 1 } : { ...cur, reaction: change.reaction };
	return { ...f, [card]: next };
}
