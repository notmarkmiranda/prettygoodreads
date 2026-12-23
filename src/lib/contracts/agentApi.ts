/**
 * Contract C4: what the app sends the agent and what it gets back.
 *
 * The app calls the agent (an mda deployment) with the reader's Supabase
 * access token as `Authorization: Bearer`. The agent forwards that token to
 * the MCP server from tool code; the model never sees it. Every run starts
 * from the app while the reader is signed in, and only when the admin AI
 * switch is on. Frozen once approved: a change needs Mark's OK and a matching
 * change in the agent repo.
 */
import type { CardId } from './yearFacts.ts';

/**
 * What the reader did with a pick. `skipped` means never suggest it again.
 * `dismissed` (the X on Home) and `swapped` (no reaction for the swap window)
 * mean it can come back after the cool-down.
 */
export type PickOutcome = 'added' | 'started' | 'skipped' | 'dismissed' | 'swapped';

/** Why picks were asked for. */
export type PickTrigger = 'finished' | 'weekly' | 'ask' | 'swap';

/**
 * Outcomes the agent hasn't reported yet. The app sends them with its next
 * request, and the agent posts them to LangSmith as feedback on the run that
 * made the pick. (This replaces a nightly job, which would have needed to read
 * every reader's data without them signed in.)
 */
export interface PickOutcomeReport {
	traceId: string;
	setId: string;
	position: number;
	outcome: PickOutcome | null;
	/** Set when a picked book later became finished or abandoned. */
	laterStatus: 'finished' | 'abandoned' | null;
	/**
	 * The reader's thumbs on the whole set (added Dec 23, approved by Mark).
	 * Repeated on each report of the set; post it once per set.
	 */
	setReaction?: 'up' | 'down' | null;
}

export interface PicksRequest {
	kind: 'picks';
	trigger: PickTrigger;
	/** The book just finished, for trigger "finished". */
	finishedBookId?: string;
	/** What the reader typed, for trigger "ask". Follow-ups use the same thread. */
	ask?: string;
	outcomes: PickOutcomeReport[];
}

export interface Pick {
	position: 1 | 2 | 3;
	title: string;
	author: string | null;
	pages: number | null;
	openLibraryId: string | null;
	isbn: string | null;
	coverUrl: string | null;
	/** One line drawn from the reader's own history. */
	reason: string;
	/** e.g. "About 2 weeks at your pace". Null when there's no pace to go on. */
	paceNote: string | null;
	/** A book already on the reader's Up next shelf. At most one per set, always last. */
	fromUpNext: boolean;
	/** reading.books id, when fromUpNext. */
	bookId: string | null;
}

export interface PicksResponse {
	kind: 'picks';
	setId: string;
	/** LangSmith run id of this run; saved with each pick. */
	traceId: string;
	agentVersion: string;
	/** Usually 3. Fewer when the run hit its limits; empty when nothing fit. */
	picks: Pick[];
	/** For Ask: a short line back to the reader, e.g. "Three under 300 pages". */
	message: string | null;
}

export interface RecapRequest {
	kind: 'recap';
	/** The agent reads the frozen facts with get_year_facts. */
	year: number;
}

export interface RecapCard {
	/** The AI's line for this card. */
	line: string;
	/**
	 * False when the fact check failed after retries; the app shows the card's
	 * template copy instead.
	 */
	passedFactCheck: boolean;
}

export interface RecapResponse {
	kind: 'recap';
	year: number;
	traceId: string;
	agentVersion: string;
	cards: Partial<Record<CardId, RecapCard>>;
	/** Step 1 names the type by rules; the AI writes the description (and, in the v2 experiment, the name). */
	readerType: { name: string; description: string } | null;
	/** Suggested card order; null keeps the default. */
	order: CardId[] | null;
}

export type AgentRequest = PicksRequest | RecapRequest;
export type AgentResponse = PicksResponse | RecapResponse;
