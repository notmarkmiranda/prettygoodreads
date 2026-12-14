import { describe, expect, it } from 'vitest';
import {
	filterCounts,
	libraryList,
	parseFilter,
	parseRatingFilter,
	ratingFilterCounts,
	recommenderCounts,
	statusLine
} from './library';
import type { Book } from './data';

type B = Pick<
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
	Partial<Pick<Book, 'tags' | 'referred_by' | 'reread_of'>>;
const book = (id: string, status: Book['status'], extra: Partial<B> = {}): B => ({
	id,
	title: id,
	author: null,
	status,
	started_on: '2026-01-01',
	finished_on: null,
	created_at: '2026-01-01T00:00:00Z',
	up_next_rank: null,
	...extra
});

const books: B[] = [
	book('Old finished', 'finished', { finished_on: '2025-03-01' }),
	book('Up two', 'up_next', { up_next_rank: 2 }),
	book('Soul of Discipline', 'abandoned', { author: 'Brad Stulberg', started_on: '2026-09-10' }),
	book('Reading now', 'reading', { started_on: '2026-11-20' }),
	book('New finished', 'finished', { finished_on: '2026-11-24' }),
	book('Up one', 'up_next', { up_next_rank: 1 })
];
const ids = (bs: B[]) => bs.map((b) => b.id);

describe('libraryList', () => {
	it('All: grouped by status — reading, Up next in order, finished, then didn’t finish', () => {
		expect(ids(libraryList(books, 'all', ''))).toEqual([
			'Reading now',
			'Up one',
			'Up two',
			'New finished',
			'Old finished',
			'Soul of Discipline'
		]);
	});
	it('filters by status, finished newest first', () => {
		expect(ids(libraryList(books, 'finished', ''))).toEqual(['New finished', 'Old finished']);
		expect(ids(libraryList(books, 'abandoned', ''))).toEqual(['Soul of Discipline']);
	});
	it('searches title and author forgivingly, within the filter', () => {
		expect(ids(libraryList(books, 'all', 'stulberg'))).toEqual(['Soul of Discipline']);
		expect(ids(libraryList(books, 'all', 'disciplin'))).toEqual(['Soul of Discipline']);
		expect(libraryList(books, 'finished', 'stulberg')).toEqual([]);
	});
});

describe('tags and recommended by', () => {
	const tagged: B[] = [
		book('Dune', 'finished', { tags: ['sci-fi', 'classic'], finished_on: '2026-05-01' }),
		book('Piranesi', 'reading', { tags: ['fantasy'], referred_by: 'Tyler' }),
		book('Foundation', 'up_next', { tags: ['sci-fi'], up_next_rank: 1 })
	];
	it('filters by tag, combined with the status filter', () => {
		expect(ids(libraryList(tagged, 'all', '', 'sci-fi'))).toEqual(['Foundation', 'Dune']);
		expect(ids(libraryList(tagged, 'finished', '', 'sci-fi'))).toEqual(['Dune']);
		expect(libraryList(tagged, 'reading', '', 'sci-fi')).toEqual([]);
	});
	it('filters by who recommended it, ignoring case and spaces, with tag and status', () => {
		const more = [
			...tagged,
			book('Dune Messiah', 'up_next', { tags: ['sci-fi'], referred_by: ' tyler ', up_next_rank: 2 })
		];
		expect(ids(libraryList(more, 'all', '', null, 'TYLER'))).toEqual(['Piranesi', 'Dune Messiah']);
		expect(ids(libraryList(more, 'all', '', 'sci-fi', 'Tyler'))).toEqual(['Dune Messiah']);
		expect(libraryList(more, 'finished', '', null, 'Tyler')).toEqual([]);
	});

	it('counts recommenders, merging spellings, most first', () => {
		expect(
			recommenderCounts([
				{ referred_by: ' tyler ' },
				{ referred_by: 'Tyler' },
				{ referred_by: 'Mom' },
				{ referred_by: null },
				{ referred_by: '  ' }
			])
		).toEqual([
			{ name: 'Tyler', count: 2 },
			{ name: 'Mom', count: 1 }
		]);
	});

	it('search also matches tags and who recommended it', () => {
		expect(ids(libraryList(tagged, 'all', 'classic'))).toEqual(['Dune']);
		expect(ids(libraryList(tagged, 'all', 'tyler'))).toEqual(['Piranesi']);
	});
});

describe('filterCounts and labels', () => {
	it('counts each status', () => {
		expect(filterCounts(books)).toEqual({
			all: 6,
			reading: 1,
			up_next: 2,
			finished: 2,
			abandoned: 1
		});
	});
	it('describes each status', () => {
		expect(statusLine(books[1])).toBe('Up next #2');
		expect(statusLine(book('x', 'finished'))).toBe('Finished');
		expect(statusLine(books[2])).toMatch(/^Didn't finish · started Sep 10/);
	});
	it('marks rereads', () => {
		expect(
			statusLine(book('x', 'finished', { finished_on: '2026-03-01', reread_of: 'y' }))
		).toMatch(/^Finished Mar 1.* · reread$/);
	});
	it('falls back to All for an unknown filter in the URL', () => {
		expect(parseFilter('abandoned')).toBe('abandoned');
		expect(parseFilter('nope')).toBe('all');
		expect(parseFilter(null)).toBe('all');
	});
});

describe('rating filter', () => {
	const b = (id: string, status: Book['status'], rating: Book['rating']) => ({
		id,
		title: id,
		author: null,
		status,
		started_on: '2026-01-01',
		finished_on: status === 'finished' ? '2026-01-10' : null,
		created_at: '2026-01-01T00:00:00Z',
		up_next_rank: null,
		rating
	});
	const books = [
		b('a', 'finished', 'up'),
		b('b', 'finished', null),
		b('c', 'abandoned', 'down'),
		b('d', 'up_next', null),
		b('e', 'reading', null)
	];

	it('counts each rating, and only finished or abandoned books as unrated', () => {
		expect(ratingFilterCounts(books)).toEqual({ up: 1, meh: 0, down: 1, unrated: 1 });
	});

	it('filters the list', () => {
		expect(libraryList(books, 'all', '', null, null, 'up').map((x) => x.id)).toEqual(['a']);
		expect(libraryList(books, 'all', '', null, null, 'unrated').map((x) => x.id)).toEqual(['b']);
		expect(parseRatingFilter('nope')).toBeNull();
	});
});
