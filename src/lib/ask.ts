/**
 * Ask for picks from the Add book search field. The field does both jobs: an
 * "Ask for picks" row sits right under it, above the search results, whenever
 * there's text. A clear request (isClearRequest) asks by itself once the reader
 * stops typing for AUTO_ASK_DELAY_MS; anything else waits for a tap on the row.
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

/** How long the text must sit unchanged before a clear request asks by itself. */
export const AUTO_ASK_DELAY_MS = 1500;

const REQUEST_STARTS = [
	...QUESTION_STARTS,
	'recommend',
	'suggest',
	'looking for',
	'i want',
	'give me'
];
const PAGE_LIMIT =
	/\b(under|less than|fewer than|at most|up to|no more than|over|more than)\s+\d[\d,]*\s*pages?\b/;
const LIKE_A_BOOK = /\b(books?|something|anything|reads?)\s+like\b/;

/**
 * Clearly a request for picks rather than a title search, so it asks on its own
 * once the reader stops typing: it starts like a request ("something…",
 * "recommend…"), ends with "?", names a page limit ("under 300 pages") or asks
 * for books like another. Plain titles and authors never match.
 */
export function isClearRequest(text: string): boolean {
	const t = askText(text).toLowerCase();
	if (t.length < 8) return false;
	if (REQUEST_STARTS.some((s) => t === s || t.startsWith(`${s} `))) return true;
	return t.endsWith('?') || PAGE_LIMIT.test(t) || LIKE_A_BOOK.test(t);
}

/** The row's label. */
export const askLabel = (text: string): string => `Ask for picks: '${askText(text)}'`;
