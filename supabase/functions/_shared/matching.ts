// GENERATED from src/lib/matching.ts by scripts/sync-functions-shared.mjs. Do not edit.
/**
 * Matching imported books to Open Library, conservatively: a wrong cover is
 * worse than none. A title + author search result is accepted only when the
 * title and an author clearly agree; an ISBN lookup is trusted as exact.
 * Existing values are never overwritten.
 */
import type { BookResult } from './openlibrary.ts';

const norm = (s: string) =>
	s
		.normalize('NFKD')
		.replace(/\p{M}/gu, '') // accents
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

/** Title without a trailing "(Series, #2)", a subtitle, or a leading article. */
function mainTitle(t: string): string {
	const noSeries = t.replace(/\s*\([^)]*#\s*\d+[^)]*\)\s*$/, '');
	const noSubtitle = noSeries.split(/[:–—]/)[0];
	return norm(noSubtitle).replace(/^(the|a|an) /, '');
}

export function titlesMatch(a: string, b: string): boolean {
	const ma = mainTitle(a);
	return ma.length > 0 && (ma === mainTitle(b) || norm(a) === norm(b));
}

/** Same full name, or same surname with the same first initial ("J. Smith" ~ "John Smith"). */
export function authorsMatch(author: string | null, candidates: string[]): boolean {
	if (!author) return false;
	const a = norm(author).split(' ');
	return candidates.some((c) => {
		const b = norm(c).split(' ');
		if (a.join(' ') === b.join(' ')) return true;
		if (a.at(-1) !== b.at(-1) || !a[0] || !b[0]) return false;
		// Initials only stand in for a name when one side actually is an initial.
		if (a[0].length > 1 && b[0].length > 1) return a[0] === b[0];
		return a[0][0] === b[0][0];
	});
}

export interface MatchableBook {
	title: string;
	author: string | null;
	isbn: string | null;
	cover_url: string | null;
	total_pages: number | null;
	open_library_id: string | null;
}

/** Best confident result: prefer one with a cover. Null if none is confident. */
export function pickMatch(
	book: MatchableBook,
	results: BookResult[],
	byIsbn: boolean
): BookResult | null {
	const ok = byIsbn
		? results
		: results.filter(
				(r) => titlesMatch(book.title, r.title) && authorsMatch(book.author, r.authors)
			);
	return ok.find((r) => r.coverUrl) ?? ok[0] ?? null;
}

/** Fields to save for a match: only what the book is missing, plus the check time. */
export function matchPatch(book: MatchableBook, r: BookResult | null, now: string) {
	const patch: {
		ol_checked_at: string;
		cover_url?: string;
		open_library_id?: string;
		total_pages?: number;
	} = { ol_checked_at: now };
	if (!r) return patch;
	if (!book.cover_url && r.coverUrl) patch.cover_url = r.coverUrl;
	// Only Open Library IDs belong in open_library_id (Google results are "google:…").
	if (!book.open_library_id && r.externalId.startsWith('/')) patch.open_library_id = r.externalId;
	if (!book.total_pages && r.pages) patch.total_pages = r.pages;
	return patch;
}
