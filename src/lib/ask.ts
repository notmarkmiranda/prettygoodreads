/**
 * Ask for picks from the Add book search field. The field does both jobs:
 * results always end with an "Ask for picks" row, which moves to the top when
 * the text reads like a question. Nothing reaches the agent until Ask is tapped.
 */

/** Shortest text that gets an Ask row (same as search). */
export const ASK_MIN_LENGTH = 2;
/** Longest Ask sent to the agent. */
export const ASK_MAX_LENGTH = 300;

const QUESTION_STARTS = ['something', 'a book', 'what should'];

/** The text, tidied for sending: trimmed, spaces collapsed, capped. */
export const askText = (text: string): string =>
	text.trim().replace(/\s+/g, ' ').slice(0, ASK_MAX_LENGTH);

/** Show the Ask row at all. */
export const showAskRow = (text: string): boolean => askText(text).length >= ASK_MIN_LENGTH;

/**
 * Reads like a question: starts with "something", "a book" or "what should",
 * or (once the search has finished) no book matches.
 */
export function looksLikeQuestion(
	text: string,
	search: { done: boolean; results: number }
): boolean {
	const t = askText(text).toLowerCase();
	if (QUESTION_STARTS.some((s) => t === s || t.startsWith(`${s} `))) return true;
	return search.done && search.results === 0 && t.length >= ASK_MIN_LENGTH;
}

/** The row's label. */
export const askLabel = (text: string): string => `Ask for picks: '${askText(text)}'`;
