import { describe, expect, it } from 'vitest';
import { subjectParts, suggestTags, tagKey } from './subjects';

// Shaped like real Open Library subjects for a popular novel, clutter included.
const OL = [
	'Fiction',
	'Science fiction',
	'Space flight',
	'Astronauts',
	'Interplanetary voyages, fiction',
	'Survival',
	'Fiction, science fiction, general',
	'Accessible book',
	'Protected DAISY',
	'nyt:hardcover-fiction=2021-05-23',
	'New York Times bestseller',
	'Large type books',
	'Amnesia',
	'Ficción',
	'Mars (Planet)',
	'21st century'
];
// Google Books categories.
const GOOGLE = ['Fiction / Science Fiction / Space Opera'];

describe('subjectParts', () => {
	it('cleans one subject into useful parts', () => {
		expect(subjectParts('Interplanetary voyages, fiction')).toEqual(['interplanetary voyages']);
		expect(subjectParts('Fiction / Science Fiction / Space Opera')).toEqual([
			'science fiction',
			'space opera'
		]);
		expect(subjectParts('Mars (Planet)')).toEqual(['mars']);
	});
	it('drops library labels, codes, years and other scripts', () => {
		for (const junk of [
			'Accessible book',
			'nyt:hardcover-fiction=2021',
			'21st century',
			'Ficción',
			'Large type books'
		])
			expect(subjectParts(junk)).toEqual([]);
	});
});

describe('suggestTags', () => {
	it('suggests a handful, most-mentioned first, Google counting double', () => {
		expect(suggestTags([{ subjects: OL }, { subjects: GOOGLE, curated: true }], [])).toEqual([
			'science fiction',
			'space opera',
			'mars',
			'amnesia',
			'survival'
		]);
	});
	it('uses your spelling for a tag you already have, and puts it first', () => {
		const s = suggestTags(
			[{ subjects: OL }, { subjects: GOOGLE, curated: true }],
			['sci-fi', 'poetry']
		);
		expect(s[0]).toBe('sci-fi');
		expect(s).not.toContain('science fiction');
	});
	it('leaves out tags the book already has, in any spelling', () => {
		expect(suggestTags([{ subjects: GOOGLE, curated: true }], [], ['scifi'])).toEqual([
			'space opera'
		]);
	});
	it('treats spellings of the same idea as one', () => {
		expect(tagKey('Science Fiction')).toBe(tagKey('sci-fi'));
		expect(tagKey('Memoirs')).toBe(tagKey('memoir'));
	});
	it('returns nothing when there are no subjects', () => {
		expect(suggestTags([{ subjects: [] }], ['sci-fi'])).toEqual([]);
	});
});
