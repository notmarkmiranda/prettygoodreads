import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyScore } from './fuzzy';

const shelf = [
	'Tomorrow, and Tomorrow, and Tomorrow Gabrielle Zevin',
	'The Wager David Grann',
	'Four Thousand Weeks Oliver Burkeman',
	'Piranesi Susanna Clarke',
	'Project Hail Mary Andy Weir',
	'Dungeon Crawler Carl Matt Dinniman',
	'Cien años de soledad Gabriel García Márquez'
];
const find = (q: string) => fuzzyFilter(shelf, q, (s) => s)[0];

describe('fuzzy find', () => {
	it('matches dropped letters and the author', () => {
		expect(find('tmrow zevin')).toMatch(/^Tomorrow/);
	});

	it('matches typos', () => {
		expect(find('piranisi')).toMatch(/^Piranesi/);
		expect(find('burkman')).toMatch(/^Four Thousand/);
	});

	it('matches partial words in any order', () => {
		expect(find('hail proj')).toMatch(/^Project Hail Mary/);
		expect(find('crawl')).toMatch(/^Dungeon Crawler/);
	});

	it('ignores accents, case and punctuation', () => {
		expect(find('anos soledad garcia')).toMatch(/^Cien/);
		expect(find('TOMORROW,')).toMatch(/^Tomorrow/);
	});

	it('requires every word to match something', () => {
		expect(fuzzyScore('wager zebra', shelf[1])).toBe(0);
		expect(fuzzyFilter(shelf, 'xylophone', (s) => s)).toEqual([]);
	});

	it('ranks exact words above loose matches', () => {
		// "weir" is exact for Andy Weir; "Weeks" only shares a prefix.
		expect(find('weir')).toMatch(/^Project Hail Mary/);
	});

	it('returns nothing for an empty query', () => {
		expect(fuzzyScore('  ', shelf[0])).toBe(0);
	});
});
