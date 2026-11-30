import { describe, expect, it } from 'vitest';
import { extrasToRow, normalizeTags, tagCounts } from './tags';

describe('tags', () => {
	it('trims, lowercases, collapses spaces and drops duplicates and empties', () => {
		expect(normalizeTags([' Sci-Fi ', 'sci-fi', 'Book  Club', '', '  '])).toEqual([
			'sci-fi',
			'book club'
		]);
	});
	it('caps the number and length of tags', () => {
		const many = Array.from({ length: 40 }, (_, i) => `t${i}`);
		expect(normalizeTags(many)).toHaveLength(30);
		expect(normalizeTags(['x'.repeat(60)])[0]).toHaveLength(40);
	});
	it('counts tags across books, most used first', () => {
		expect(tagCounts([{ tags: ['a', 'b'] }, { tags: ['b'] }, { tags: [] }])).toEqual([
			{ tag: 'b', count: 2 },
			{ tag: 'a', count: 1 }
		]);
	});
	it('turns form fields into columns, blank recommender as null', () => {
		expect(extrasToRow({ tags: ['Fav'], referred_by: '  ' })).toEqual({
			tags: ['fav'],
			referred_by: null
		});
		expect(extrasToRow({ tags: [], referred_by: ' Tyler ' }).referred_by).toBe('Tyler');
	});
});
