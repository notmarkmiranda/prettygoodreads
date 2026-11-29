import { describe, expect, it } from 'vitest';
import { authorsMatch, matchPatch, pickMatch, titlesMatch, type MatchableBook } from './matching';
import type { BookResult } from './openlibrary';

const r = (over: Partial<BookResult>): BookResult => ({
	externalId: '/works/OL1W',
	title: 'Project Hail Mary',
	author: 'Andy Weir',
	authors: ['Andy Weir'],
	coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
	pages: 496,
	...over
});
const book = (over: Partial<MatchableBook> = {}): MatchableBook => ({
	title: 'Project Hail Mary',
	author: 'Andy Weir',
	isbn: null,
	cover_url: null,
	total_pages: null,
	open_library_id: null,
	...over
});

describe('titlesMatch', () => {
	it('ignores series suffixes, subtitles, articles, case and punctuation', () => {
		expect(
			titlesMatch('Dungeon Crawler Carl (Dungeon Crawler Carl, #1)', 'Dungeon Crawler Carl')
		).toBe(true);
		expect(
			titlesMatch('Four Thousand Weeks: Time Management for Mortals', 'Four Thousand Weeks')
		).toBe(true);
		expect(titlesMatch('The Wager', 'Wager')).toBe(true);
		expect(
			titlesMatch('Tomorrow, and Tomorrow, and Tomorrow', 'tomorrow and tomorrow and tomorrow')
		).toBe(true);
	});

	it('rejects different books', () => {
		expect(titlesMatch('Project Hail Mary', 'The Martian')).toBe(false);
		expect(titlesMatch('Dune', 'Dune Messiah')).toBe(false);
	});
});

describe('authorsMatch', () => {
	it('matches full names, initials and accents', () => {
		expect(authorsMatch('Andy Weir', ['Andy Weir'])).toBe(true);
		expect(authorsMatch('J.R.R. Tolkien', ['J. R. R. Tolkien'])).toBe(true);
		expect(authorsMatch('Gabriel Garcia Marquez', ['Gabriel García Márquez'])).toBe(true);
		expect(authorsMatch('B. Kingsolver', ['Barbara Kingsolver'])).toBe(true);
	});

	it('rejects different people and missing authors', () => {
		expect(authorsMatch('Andy Weir', ['Andrew Smith'])).toBe(false);
		expect(authorsMatch('John Green', ['Jane Green'])).toBe(false);
		expect(authorsMatch(null, ['Andy Weir'])).toBe(false);
	});
});

describe('pickMatch', () => {
	it('takes a confident title + author result, preferring one with a cover', () => {
		const results = [r({ coverUrl: null, externalId: '/works/A' }), r({ externalId: '/works/B' })];
		expect(pickMatch(book(), results, false)?.externalId).toBe('/works/B');
	});

	it('refuses a search result with the wrong author or title', () => {
		expect(pickMatch(book(), [r({ authors: ['Someone Else'] })], false)).toBeNull();
		expect(pickMatch(book(), [r({ title: 'The Martian' })], false)).toBeNull();
	});

	it('trusts an ISBN lookup even if the edition title differs', () => {
		expect(
			pickMatch(book(), [r({ title: 'Projekt Hail Mary', authors: [] })], true)
		).not.toBeNull();
	});
});

describe('matchPatch', () => {
	const now = '2026-11-29T12:00:00Z';

	it('fills only what is missing and records the check', () => {
		expect(matchPatch(book({ total_pages: 476 }), r({}), now)).toEqual({
			ol_checked_at: now,
			cover_url: 'https://covers.openlibrary.org/b/id/1-M.jpg',
			open_library_id: '/works/OL1W'
		});
	});

	it('records a check with no changes when nothing matched', () => {
		expect(matchPatch(book(), null, now)).toEqual({ ol_checked_at: now });
	});

	it('never replaces an existing cover', () => {
		expect(matchPatch(book({ cover_url: 'mine.jpg' }), r({}), now).cover_url).toBeUndefined();
	});
});
