/**
 * The loose "same book" key across libraries, matching the database function
 * reading.book_key(title, author) in supabase/migrations/20261214000000_ratings.sql:
 * the title without subtitle or series, and the author's last name, letters
 * and digits only, lowercased. "Piranesi (Piranesi #1)" + "Susanna Clarke"
 * gives "piranesi|clarke". Null when both halves are empty.
 *
 * The CI integration test compares this with the database function.
 */
export function bookKey(
	title: string | null | undefined,
	author: string | null | undefined
): string | null {
	const keep = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
	// regexp_replace(title, '\s*[:(].*$', ''): Postgres's "." also matches newlines.
	const t = keep((title ?? '').replace(/\s*[:(][\s\S]*$/, ''));
	// split_part(author, ',', 1) keeps "Clarke" from "Clarke, Susanna"; then the last word.
	const first = (author ?? '').split(',')[0];
	const last = first.match(/(\S+)\s*$/)?.[1] ?? '';
	const key = `${t}|${keep(last)}`;
	return key === '|' ? null : key;
}
