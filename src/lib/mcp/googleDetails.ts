/**
 * Google Books as the fallback for a book's description and subjects when
 * Open Library has none (common for new releases). Uses the app's public
 * Google Books key (PUBLIC_GOOGLE_BOOKS_KEY, the one the public book page
 * uses); without it, nothing is asked. Best effort: Google being down, slow or
 * out of quota gives null, and the tool answers with what Open Library had.
 * The description is cleaned to plain text (cleanDescription) and is untrusted
 * data, like everything from Open Library.
 */
import {
	findGoogleVolume,
	GOOGLE_HEADERS,
	googleBooksUrl,
	googleSearchParams
} from '../googleMatch.ts';
import { suggestTags } from '../subjects.ts';
import type { DescriptionSource } from '../contracts/mcp.ts';

/** Per request; the tool's own Open Library deadline still applies. */
const GOOGLE_MS = 6000;
/** At most this many cleaned subjects (same as search_candidates). */
const MAX_GOOGLE_SUBJECTS = 10;

/**
 * How much of a description the agent gets (Dec 29): the whole blurb, not the
 * public page's 400-character teaser (the agent's grounded Discuss mode leans on it).
 */
export const AI_DESCRIPTION_MAX = 4000;

export interface GoogleDetails {
	description: string | null;
	subjects: string[];
}

/**
 * The same book on Google Books (ISBN first, then title and author, by
 * pickGoogleMatch's strict rules): its description and categories as subjects.
 * Null when there's no key, no confident match, or any failure. Never throws.
 */
export async function googleDetails(
	book: { title: string; authors: string[]; isbns: string[] },
	signal?: AbortSignal
): Promise<GoogleDetails | null> {
	const key = process.env.PUBLIC_GOOGLE_BOOKS_KEY;
	if (!key || !book.title.trim()) return null;
	const search = async (q: string): Promise<unknown> => {
		const timeout = AbortSignal.timeout(GOOGLE_MS);
		const res = await fetch(googleBooksUrl('/volumes', googleSearchParams(q), key), {
			headers: GOOGLE_HEADERS,
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout
		});
		if (!res.ok) throw new Error(`Google Books ${res.status}`);
		return res.json();
	};
	try {
		const v = await findGoogleVolume(book, search, AI_DESCRIPTION_MAX);
		if (!v) return null;
		return {
			description: v.description || null,
			subjects: suggestTags(
				[{ subjects: v.categories, curated: true }],
				[],
				[],
				MAX_GOOGLE_SUBJECTS
			)
		};
	} catch (e) {
		console.error('mcp: Google Books unavailable', String(e));
		return null;
	}
}

/**
 * Open Library's description and subjects; when Open Library has no
 * description, Google's (and Google's categories when Open Library has no
 * subjects either). Google is asked only when the description is missing.
 */
export async function withGoogleFallback(
	ol: { description: string | null; subjects: string[] },
	book: { title: string; authors: string[]; isbns: string[] },
	signal?: AbortSignal
): Promise<{
	description: string | null;
	subjects: string[];
	descriptionSource: DescriptionSource;
}> {
	if (ol.description) return { ...ol, descriptionSource: 'openlibrary' };
	const g = await googleDetails(book, signal);
	return {
		description: g?.description ?? null,
		subjects: ol.subjects.length ? ol.subjects : (g?.subjects ?? []),
		descriptionSource: g?.description ? 'googlebooks' : null
	};
}
