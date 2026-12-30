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

// Discuss (added Dec 28, approved by Mark): a book club conversation about one
// book. The agent reads the book, the reader's progress and past discussions
// with get_library_book and get_discussions; the app saves the messages.

/** One message of a saved discussion (reading.discussions.messages). */
export interface DiscussMessage {
	role: 'reader' | 'agent';
	text: string;
	/** timestamptz */
	at: string;
	/** Book club questions the agent offered with this message, if any. */
	questions?: string[];
	/** LangSmith run id of the agent message. */
	traceId?: string;
	/** Agent messages (added Dec 28): the spoiler limit the reply kept to (DiscussResponse.spoilerLimitPercent). */
	spoilerLimitPercent?: number;
	/** Agent messages (added Dec 28): the reply was grounded (DiscussResponse.grounded). */
	grounded?: boolean;
	/**
	 * Agent messages (added Dec 30): the reader's 👍 ('up') or 👎 ('down') on this
	 * reply, set by the reader in the app; absent when they gave none or cleared it.
	 */
	reaction?: DiscussReaction;
}

/** A reader's reaction to one Discuss reply (DiscussMessage.reaction). */
export type DiscussReaction = 'up' | 'down';

export interface DiscussRequest {
	kind: 'discuss';
	/** reading.books id of the reader's copy. */
	bookId: string;
	/**
	 * What the reader wrote. null opens the discussion (book club questions first)
	 * or, when a saved discussion exists, asks for a check-in: the app sends null
	 * on reopening when the reader's progress has moved past the last agent
	 * message's spoilerLimitPercent (added Dec 28).
	 */
	message: string | null;
}

/**
 * How well the model says it knows the book. Anything but 'well' (or a book
 * published around or after the model's training cutoff) means grounded mode:
 * talk only from the description, subjects and the reader's own impressions.
 */
export type BookKnowledge = 'well' | 'some' | 'none';

export interface DiscussResponse {
	kind: 'discuss';
	bookId: string;
	traceId: string;
	agentVersion: string;
	/** The agent's reply, plain text. */
	reply: string;
	/** 3 to 5 book club questions when opening (or when asked); otherwise empty. */
	questions: string[];
	knowledge: BookKnowledge;
	/** True when the agent stayed with what it can verify (see BookKnowledge). */
	grounded: boolean;
	/** The progress the reply was limited to: 0 before starting, 100 when finished. */
	spoilerLimitPercent: number;
}

// Progress (added Dec 28, approved by Mark): steps a picks run streams while it
// works, on the LangGraph "custom" stream mode. Code writes every step from
// what the agent actually did (tool calls and the critic's verdicts), never the
// model's own words. Book titles come from Open Library: render as plain text.
// The run's final structured_response is unchanged.

export type PicksProgressStep =
	| 'history' // read the reader's library
	| 'search' // one Open Library search
	| 'check' // one critic pass
	| 'done'; // the set is ready

export interface PicksProgressEvent {
	type: 'picks_progress';
	step: PicksProgressStep;
	/** One plain-English line, e.g. 'Searched Open Library: "short fantasy novella"'. */
	text: string;
	/** check only: picks the critic turned down this pass, by name, with the first reason. */
	rejected?: { title: string; reason: string }[];
	/** check only: how many picks passed this pass. */
	passed?: number;
	/** timestamptz */
	at: string;
}

export type AgentRequest = PicksRequest | RecapRequest | DiscussRequest;
export type AgentResponse = PicksResponse | RecapResponse | DiscussResponse;
