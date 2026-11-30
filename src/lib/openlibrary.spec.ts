import { describe, expect, it } from 'vitest';
import { coverPatch, type BookResult } from './openlibrary';

const result: BookResult = {
	externalId: '/works/OL1W',
	title: 'Project Hail Mary',
	author: 'Andy Weir',
	coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
	pages: 496,
	authors: ['Andy Weir']
};

describe('coverPatch', () => {
	it('fills in missing author, pages and ID along with the cover', () => {
		const book = { cover_url: null, author: null, total_pages: null, external_id: null };
		expect(coverPatch(book, result)).toEqual({
			cover_url: result.coverUrl,
			author: 'Andy Weir',
			total_pages: 496,
			external_id: '/works/OL1W'
		});
	});

	it('never overwrites values the book already has', () => {
		// Imported books keep their own page count: stats depend on it.
		const book = { cover_url: null, author: 'A. Weir', total_pages: 536, external_id: '/works/X' };
		expect(coverPatch(book, result)).toEqual({ cover_url: result.coverUrl });
	});

	it('keeps an existing cover while filling in the author', () => {
		const book = { cover_url: 'mine.jpg', author: null, total_pages: 536, external_id: '/works/X' };
		expect(coverPatch(book, result)).toEqual({ author: 'Andy Weir' });
	});

	it('treats a blank author as missing', () => {
		const book = { cover_url: null, author: '  ', total_pages: 536, external_id: null };
		expect(coverPatch(book, result)).toMatchObject({ author: 'Andy Weir' });
	});

	it('skips fields the result does not have', () => {
		const book = { cover_url: null, author: null, total_pages: null, external_id: null };
		const bare = { ...result, author: null, pages: null };
		expect(coverPatch(book, bare)).toEqual({
			cover_url: result.coverUrl,
			external_id: '/works/OL1W'
		});
	});
});
