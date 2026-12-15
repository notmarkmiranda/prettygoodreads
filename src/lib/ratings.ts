/**
 * Ratings: 😀 liked it, 😐 meh, ☹️ didn't like it. Each copy of a book has its
 * own rating; everyone signed in can see the totals across readers (never who
 * gave which), through reading.rating_counts().
 */
export type Rating = 'up' | 'meh' | 'down';

// Worst to best, left to right: thumbs up sits on the right.
export const RATINGS: { value: Rating; emoji: string; label: string }[] = [
	{ value: 'down', emoji: '☹️', label: "Didn't like it" },
	{ value: 'meh', emoji: '😐', label: 'Meh' },
	{ value: 'up', emoji: '😀', label: 'Liked it' }
];

export interface RatingCounts {
	up: number;
	meh: number;
	down: number;
}

export const totalRatings = (c: RatingCounts | null | undefined) => (c ? c.up + c.meh + c.down : 0);

/** Goodreads stars → a rating: 4–5 😀, 3 😐, 1–2 ☹️, 0 (unrated) → null. */
export function goodreadsRating(stars: string | number | null | undefined): Rating | null {
	const n = Math.round(Number(stars));
	if (!Number.isFinite(n) || n <= 0) return null;
	return n >= 4 ? 'up' : n === 3 ? 'meh' : 'down';
}

/** What identifies a book across libraries, for rating_counts(). */
export interface RatingKey {
	isbn?: string | null;
	/** Open Library work, "/works/OL…W". */
	work?: string | null;
	/** Google Books ID, "google:…". */
	ext?: string | null;
	title?: string | null;
	author?: string | null;
}

/** The key for a book in a library, a search result or a recommendation. */
export function ratingKey(b: {
	isbn?: string | null;
	open_library_id?: string | null;
	external_id?: string | null;
	externalId?: string | null;
	title?: string | null;
	author?: string | null;
}): RatingKey {
	const ext = b.external_id ?? b.externalId ?? null;
	const work = b.open_library_id ?? (ext?.startsWith('/works/') ? ext : null);
	return {
		isbn: b.isbn ?? null,
		work,
		ext: ext?.startsWith('google:') ? ext : null,
		title: b.title ?? null,
		author: b.author ?? null
	};
}
