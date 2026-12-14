import { describe, expect, it } from 'vitest';
import { goodreadsRating, ratingKey, totalRatings } from './ratings';

describe('goodreadsRating', () => {
	it('maps stars to thumbs', () => {
		expect(goodreadsRating('5.0')).toBe('up');
		expect(goodreadsRating('4')).toBe('up');
		expect(goodreadsRating('3.0')).toBe('meh');
		expect(goodreadsRating('2')).toBe('down');
		expect(goodreadsRating(1)).toBe('down');
	});

	it('treats 0 and blanks as unrated', () => {
		expect(goodreadsRating('0')).toBeNull();
		expect(goodreadsRating('')).toBeNull();
		expect(goodreadsRating(undefined)).toBeNull();
		expect(goodreadsRating('n/a')).toBeNull();
	});
});

describe('ratingKey', () => {
	it('uses the Open Library work from a book or a search result', () => {
		expect(
			ratingKey({ title: 'Dune', author: 'Frank Herbert', external_id: '/works/OL1W' })
		).toEqual({
			isbn: null,
			work: '/works/OL1W',
			ext: null,
			title: 'Dune',
			author: 'Frank Herbert'
		});
		expect(
			ratingKey({ title: 'Dune', externalId: 'google:abc', isbn: '9780441013593' })
		).toMatchObject({
			isbn: '9780441013593',
			work: null,
			ext: 'google:abc'
		});
	});

	it('prefers the matched Open Library work over a Goodreads ID', () => {
		expect(
			ratingKey({ title: 'X', external_id: 'goodreads:12', open_library_id: '/works/OL9W' })
		).toMatchObject({ work: '/works/OL9W', ext: null });
	});
});

it('totals ratings', () => {
	expect(totalRatings({ up: 3, meh: 1, down: 2 })).toBe(6);
	expect(totalRatings(null)).toBe(0);
});
