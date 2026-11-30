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
	Partial<Pick<Book, 'tags' | 'referred_by'>>;

/** The date that best says when you last did something with the book. */
const activity = (b: LibraryBook) => b.finished_on ?? b.started_on ?? b.created_at.slice(0, 10);

const ORDER: Record<Book['status'], number> = { reading: 0, up_next: 1, finished: 2, abandoned: 3 };

/**
 * Sort for a filter. Up next keeps its priority order; finished is newest
 * first; "All" puts reading, then Up next (in order), then the rest by most
 * recent activity.
 */
function sortFor<T extends LibraryBook>(books: T[], filter: LibraryFilter): T[] {
	const byRank = (a: T, b: T) => (a.up_next_rank ?? 1e9) - (b.up_next_rank ?? 1e9);
	const recent = (a: T, b: T) => activity(b).localeCompare(activity(a));
	return [...books].sort((a, b) => {
		if (filter === 'all' && a.status !== b.status) {
			const ga = Math.min(ORDER[a.status], 2);
			const gb = Math.min(ORDER[b.status], 2);
			if (ga !== gb) return ga - gb;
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
	tag: string | null = null
): T[] {
	const shown = sortFor(
		books.filter(
			(b) => (filter === 'all' || b.status === filter) && (!tag || (b.tags ?? []).includes(tag))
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
