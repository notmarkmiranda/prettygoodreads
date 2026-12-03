/**
 * Tag suggestions from book subjects. Open Library's subjects are rich but
 * noisy ("Accessible book", "nyt:...", "Fiction, science fiction, general");
 * Google's categories are clean but coarse ("Fiction / Science Fiction /
 * General"). This turns both into a few short, lowercase suggestions, and
 * prefers your own spelling of a tag you already use ("sci-fi", not
 * "science fiction"). Suggestions only: nothing is added without a tap.
 */
import { normalizeTag } from './tags.ts';

// Library/format/marketing labels and words too generic to be useful tags.
const JUNK = new Set([
	'fiction',
	'general',
	'nonfiction',
	'non-fiction',
	'literature',
	'novel',
	'novels',
	'readers',
	'english fiction',
	'american fiction',
	'fiction in english',
	'juvenile fiction',
	'juvenile literature',
	'large type books',
	'large print books',
	'accessible book',
	'protected daisy',
	'in library',
	'lending library',
	'internet archive wishlist',
	'open library staff picks',
	'popular print disabled books',
	'overdrive',
	'ebooks',
	'electronic books',
	'audiobooks',
	'books and reading',
	'reading level-grade 9',
	'long now manual for civilization',
	'new york times bestseller',
	'new york times reviewed',
	'bestseller',
	'bestsellers',
	'translations into english',
	'english language',
	'roman',
	'romans',
	'ficción',
	'fiction general'
]);

// Different spellings of the same idea share a key ("science fiction" = "sci-fi").
const SYNONYMS: Record<string, string> = {
	sciencefiction: 'scifi',
	sf: 'scifi',
	nonfictionnarrative: 'narrativenonfiction',
	ya: 'youngadult',
	selfhelp: 'selfhelp',
	biographyautobiography: 'biography',
	autobiography: 'biography',
	memoirs: 'memoir'
};

export function tagKey(tag: string): string {
	const k = tag.toLowerCase().replace(/[^a-z0-9]+/g, '');
	return SYNONYMS[k] ?? k;
}

/** The useful parts of one raw subject, cleaned; may be none. */
export function subjectParts(raw: string): string[] {
	if (raw.includes(':')) return []; // "nyt:...", "award:...", "place:..."
	return raw
		.split(/\s+\/\s+|,\s+|\s+--\s+/)
		.map((p) =>
			normalizeTag(
				p
					.replace(/\([^)]*\)/g, '') // "Mars (Planet)" → "mars"
					.replace(/&/g, 'and')
			)
		)
		.filter(
			(p) =>
				p.length >= 3 &&
				p.length <= 30 &&
				/^[a-z][a-z' -]*$/.test(p) && // letters only: drops years, other scripts
				!JUNK.has(p)
		);
}

/**
 * Up to `max` suggestions: tags you already use first (in your spelling),
 * then the most frequent subjects. Google's categories count double (curated).
 * Tags the book already has are left out.
 */
export function suggestTags(
	sources: { subjects: string[]; curated?: boolean }[],
	yourTags: string[],
	current: string[] = [],
	max = 5
): string[] {
	const score = new Map<string, { tag: string; n: number }>();
	for (const s of sources)
		for (const raw of s.subjects)
			for (const part of subjectParts(raw)) {
				const key = tagKey(part);
				const g = score.get(key);
				if (g) g.n += s.curated ? 2 : 1;
				else score.set(key, { tag: part, n: s.curated ? 2 : 1 });
			}
	const yours = new Map(yourTags.map((t) => [tagKey(t), t]));
	const have = new Set(current.map(tagKey));
	return [...score.entries()]
		.filter(([key]) => !have.has(key))
		.map(([key, g]) => ({ tag: yours.get(key) ?? g.tag, n: g.n, mine: yours.has(key) }))
		.sort((a, b) => Number(b.mine) - Number(a.mine) || b.n - a.n || a.tag.length - b.tag.length)
		.slice(0, max)
		.map((x) => x.tag);
}

/** Suggestions for a search result: its Open Library subjects and Google categories. */
export function suggestFor(
	r: { subjects?: string[]; categories?: string[] } | null | undefined,
	yourTags: string[],
	current: string[] = []
): string[] {
	if (!r) return [];
	return suggestTags(
		[{ subjects: r.subjects ?? [] }, { subjects: r.categories ?? [], curated: true }],
		yourTags,
		current
	);
}
