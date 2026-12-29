import { describe, expect, it } from 'vitest';
import { findGoogleVolume, googleBooksUrl, googleSearchParams } from './googleMatch.ts';

const item = (id: string, title: string, isbn: string) => ({
	id,
	volumeInfo: {
		title,
		authors: ['Roald Dahl'],
		industryIdentifiers: [{ type: 'ISBN_13', identifier: isbn }]
	}
});
const book = { title: 'Fantastic Mr Fox', authors: ['Roald Dahl'], isbns: ['9780142410349'] };

describe('googleMatch', () => {
	it('builds the volumes URL with the key and country', () => {
		const u = new URL(googleBooksUrl('/volumes', googleSearchParams('isbn:1'), 'k'));
		expect(u.origin + u.pathname).toBe('https://www.googleapis.com/books/v1/volumes');
		expect(Object.fromEntries(u.searchParams)).toEqual({
			q: 'isbn:1',
			maxResults: '5',
			printType: 'books',
			country: 'US',
			key: 'k'
		});
	});

	it('ISBN first; no second search when it matches', async () => {
		const qs: string[] = [];
		const v = await findGoogleVolume(book, async (q) => {
			qs.push(q);
			return { items: [item('zyTCAlFPjgYC', 'Fantastic Mr. Fox', '9780142410349')] };
		});
		expect(v?.id).toBe('zyTCAlFPjgYC');
		expect(qs).toEqual(['isbn:9780142410349']);
	});

	it('then title and author; null when nothing clearly matches or no key', async () => {
		const qs: string[] = [];
		const v = await findGoogleVolume(book, async (q) => {
			qs.push(q);
			return q.startsWith('isbn:')
				? { items: [] }
				: { items: [item('abcdefghijkl', 'Fantastic Mr Fox', '9780000000002')] };
		});
		expect(v?.id).toBe('abcdefghijkl');
		expect(qs).toEqual(['isbn:9780142410349', 'intitle:"Fantastic Mr Fox" inauthor:"Roald Dahl"']);
		expect(
			await findGoogleVolume(book, async () => ({
				items: [item('abcdefghijkl', 'The Witches', '9780000000002')]
			}))
		).toBeNull();
		expect(await findGoogleVolume(book, () => null)).toBeNull();
	});
});
