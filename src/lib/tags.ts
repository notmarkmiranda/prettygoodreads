/**
 * Book tags: free-form, stored lowercase and trimmed so "Sci-Fi " and "sci-fi"
 * are the same tag.
 */
export const MAX_TAGS = 30;
export const MAX_TAG_LENGTH = 40;

export function normalizeTag(tag: string): string {
	return tag.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, MAX_TAG_LENGTH);
}

/** Normalized, de-duplicated, empties dropped, capped at MAX_TAGS. */
export function normalizeTags(tags: string[]): string[] {
	return [...new Set(tags.map(normalizeTag).filter(Boolean))].slice(0, MAX_TAGS);
}

/** Tags across books with how many books have each, most used first. */
export function tagCounts(books: { tags: string[] }[]): { tag: string; count: number }[] {
	const m = new Map<string, number>();
	for (const b of books) for (const t of b.tags) m.set(t, (m.get(t) ?? 0) + 1);
	return [...m]
		.map(([tag, count]) => ({ tag, count }))
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Form fields → book columns. */
export function extrasToRow(v: { tags: string[]; referred_by: string }) {
	return { tags: normalizeTags(v.tags), referred_by: v.referred_by.trim() || null };
}
