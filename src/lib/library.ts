/** The Library page: every book, filtered by status and searchable. */
import type { Book } from './data.ts';
import { fuzzyFilter } from './fuzzy.ts';
import { formatDate } from './format.ts';

export type LibraryFilter = 'all' | 'reading' | 'up_next' | 'finished' | 'abandoned';

export const FILTERS: { value: LibraryFilter; label: string }[] = [
	{ value: 'all', label: 'All' },
	{ value: 'reading', label: 'Reading' },
	{ value: 'up_next', label: 'Up next' },
	{ value: 'finished', label: 'Finished' },
	{ value: 'abandoned', label: "Didn't finish" }
];

export function parseFilter(v: string | null): LibraryFilter {
	return FILTERS.some((f) => f.value === v) ? (v as LibraryFilter) : 'all';
}

type LibraryBook = Pick<
	Book,
	| 'id'
	| 'title'
	| 'author'
	| 'status'
	| 'started_on'
	| 'finished_on'
	| 'created_at'
	| 'up_next_rank'
> &
	Partial<Pick<Book, 'tags' | 'referred_by' | 'reread_of' | 'rating'>>;

/** Library rating filter: one rating, or finished/abandoned books not rated yet. */
export type RatingFilter = 'up' | 'meh' | 'down' | 'unrated';
export const parseRatingFilter = (v: string | null): RatingFilter | null =>
	v === 'up' || v === 'meh' || v === 'down' || v === 'unrated' ? v : null;
const ratable = (b: LibraryBook) => b.status === 'finished' || b.status === 'abandoned';
export const matchesRating = (b: LibraryBook, r: RatingFilter | null) =>
	!r || (r === 'unrated' ? ratable(b) && !b.rating : b.rating === r);

/** How many books have each rating (and how many ratable ones have none). */
export function ratingFilterCounts(books: LibraryBook[]): Record<RatingFilter, number> {
	const c: Record<RatingFilter, number> = { up: 0, meh: 0, down: 0, unrated: 0 };
	for (const b of books) {
		if (b.rating) c[b.rating]++;
		else if (ratable(b)) c.unrated++;
	}
	return c;
}

/** The date that best says when you last did something with the book. */
const activity = (b: LibraryBook) => b.finished_on ?? b.started_on ?? b.created_at.slice(0, 10);

const ORDER: Record<Book['status'], number> = { reading: 0, up_next: 1, finished: 2, abandoned: 3 };

/**
 * Sort for a filter. Up next keeps its priority order; finished is newest
 * first; "All" groups by status (reading, Up next in order, finished, didn't
 * finish), newest first within each group, so the list can show section headings.
 */
function sortFor<T extends LibraryBook>(books: T[], filter: LibraryFilter): T[] {
	const byRank = (a: T, b: T) => (a.up_next_rank ?? 1e9) - (b.up_next_rank ?? 1e9);
	const recent = (a: T, b: T) => activity(b).localeCompare(activity(a));
	return [...books].sort((a, b) => {
		if (filter === 'all' && a.status !== b.status) {
			return ORDER[a.status] - ORDER[b.status];
		}
		if (a.status === 'up_next' && b.status === 'up_next') return byRank(a, b);
		return recent(a, b) || a.title.localeCompare(b.title);
	});
}

/**
 * Books for a status filter, an optional tag and a search (title, author, tags,
 * recommended by), best search match first when searching.
 */
export function libraryList<T extends LibraryBook>(
	books: T[],
	filter: LibraryFilter,
	query: string,
	tag: string | null = null,
	by: string | null = null,
	rating: RatingFilter | null = null
): T[] {
	const shown = sortFor(
		books.filter(
			(b) =>
				(filter === 'all' || b.status === filter) &&
				(!tag || (b.tags ?? []).includes(tag)) &&
				(!by || recommenderKey(b.referred_by) === recommenderKey(by)) &&
				matchesRating(b, rating)
		),
		filter
	);
	return query.trim()
		? fuzzyFilter(
				shown,
				query,
				(b) => `${b.title} ${b.author ?? ''} ${(b.tags ?? []).join(' ')} ${b.referred_by ?? ''}`
			)
		: shown;
}

/** "Tyler", " tyler " and "TYLER" are the same recommender. */
export const recommenderKey = (name: string | null | undefined) =>
	(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * People who recommended books, with how many each, most first. The name is
 * shown as first typed, preferring a capitalised spelling.
 */
export function recommenderCounts(
	books: { referred_by?: string | null }[]
): { name: string; count: number }[] {
	const m = new Map<string, { name: string; count: number }>();
	for (const b of books) {
		const key = recommenderKey(b.referred_by);
		if (!key) continue;
		const name = b.referred_by!.trim().replace(/\s+/g, ' ');
		const g = m.get(key);
		if (!g) m.set(key, { name, count: 1 });
		else {
			g.count++;
			// Prefer a capitalised spelling ("Tyler") over an all-lowercase one.
			if (g.name === g.name.toLowerCase() && name !== name.toLowerCase()) g.name = name;
		}
	}
	return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function filterCounts(books: LibraryBook[]): Record<LibraryFilter, number> {
	const c: Record<LibraryFilter, number> = {
		all: books.length,
		reading: 0,
		up_next: 0,
		finished: 0,
		abandoned: 0
	};
	for (const b of books) c[b.status]++;
	return c;
}

/** "Reading · since Nov 3", "Up next #4", "Finished Nov 24", "Didn't finish". */
export function statusLine(b: LibraryBook): string {
	return statusOnly(b) + (b.reread_of ? ' · reread' : '');
}

function statusOnly(b: LibraryBook): string {
	switch (b.status) {
		case 'reading':
			return b.started_on ? `Reading · since ${formatDate(b.started_on)}` : 'Reading';
		case 'up_next':
			return b.up_next_rank ? `Up next #${b.up_next_rank}` : 'Up next';
		case 'finished':
			return b.finished_on ? `Finished ${formatDate(b.finished_on)}` : 'Finished';
		case 'abandoned':
			return b.started_on ? `Didn't finish · started ${formatDate(b.started_on)}` : "Didn't finish";
	}
}

/** Section headings for the All view: "Finished", "Didn't finish"… */
export const SECTION_LABELS: Record<Book['status'], string> = {
	reading: 'Reading',
	up_next: 'Up next',
	finished: 'Finished',
	abandoned: "Didn't finish"
};
