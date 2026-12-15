/** Combining Open Library and Google Books results into one list. */
import type { BookResult } from './openlibrary.ts';
import { authorsMatch, titlesMatch } from './matching.ts';

function sameBook(a: BookResult, b: BookResult): boolean {
	if (a.isbn && b.isbn && a.isbn === b.isbn) return true;
	if (!titlesMatch(a.title, b.title)) return false;
	if (!a.author || !b.author) return !a.author && !b.author;
	return authorsMatch(a.author, b.authors.length ? b.authors : [b.author]);
}

/**
 * Primary results first; a backup result is added only when it's a different
 * book. When it's the same book, it fills the primary's missing cover, page
 * count or ISBN.
 */
export function mergeResults(primary: BookResult[], backup: BookResult[]): BookResult[] {
	const out = primary.map((r) => ({ ...r }));
	for (const b of backup) {
		const dup = out.find((r) => sameBook(r, b));
		if (!dup) {
			out.push(b);
			continue;
		}
		dup.coverUrl ??= b.coverUrl;
		dup.pages ??= b.pages;
		dup.isbn ??= b.isbn;
		// Keep Google's ID, so the book can be shared as a Google link (see publicBook.ts).
		if (b.externalId.startsWith('google:')) dup.googleId ??= b.externalId.slice('google:'.length);
		if (b.subjects?.length) dup.subjects = [...(dup.subjects ?? []), ...b.subjects];
		if (b.categories?.length) dup.categories = [...(dup.categories ?? []), ...b.categories];
	}
	return out;
}

const words = (s: string) =>
	s
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);

/**
 * Order by how many of the typed words appear in the title and author, keeping
 * each source's own order among equals. "situated duckworth" puts Situated by
 * Angela Duckworth above other books titled Situated.
 */
export function rankByQuery(results: BookResult[], query: string): BookResult[] {
	const q = words(query);
	if (!q.length) return results;
	const score = (r: BookResult) => {
		const have = new Set(words(`${r.title} ${r.authors.join(' ') || r.author || ''}`));
		return q.filter((w) => have.has(w)).length;
	};
	return results
		.map((r, i) => ({ r, i, s: score(r) }))
		.sort((a, b) => b.s - a.s || a.i - b.i)
		.map((x) => x.r);
}
