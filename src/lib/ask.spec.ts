import { describe, expect, it } from 'vitest';
import {
	askLabel,
	askText,
	isClearRequest,
	looksLikeQuestion,
	showAskRow,
	ASK_MAX_LENGTH
} from './ask.ts';

const found = { done: true, results: 5 };
const searching = { done: false, results: 0 };
const none = { done: true, results: 0 };

describe('looksLikeQuestion', () => {
	it('question openings move the row to the top, whatever the results', () => {
		for (const t of [
			'something funny',
			'Something like Piranesi',
			'a book about the sea',
			'A Book for a long flight',
			'what should I read next?',
			'  WHAT SHOULD   i read  ',
			'something'
		])
			expect(looksLikeQuestion(t, found)).toBe(true);
	});

	it('ordinary titles and authors stay a search', () => {
		for (const t of [
			'Dune',
			'Piranesi',
			'Susanna Clarke',
			'somethingness',
			'a bookshop',
			'whatever'
		])
			expect(looksLikeQuestion(t, found)).toBe(false);
	});

	it('no book matches: the text is treated as a question', () => {
		expect(looksLikeQuestion('cozy mystery set in a bakery', none)).toBe(true);
	});

	it('not while the search is still running', () => {
		expect(looksLikeQuestion('cozy mystery set in a bakery', searching)).toBe(false);
	});

	it('too short to ask', () => {
		expect(looksLikeQuestion('a', none)).toBe(false);
		expect(showAskRow(' a ')).toBe(false);
		expect(showAskRow('ab')).toBe(true);
	});
});

describe('askText and askLabel', () => {
	it('tidies the text', () => {
		expect(askText('  short   books\n please ')).toBe('short books please');
		expect(askText('x'.repeat(500))).toHaveLength(ASK_MAX_LENGTH);
	});

	it('labels the row with the text', () => {
		expect(askLabel(' something short ')).toBe("Ask for picks: 'something short'");
	});
});

describe('isClearRequest (asks by itself)', () => {
	it('matches clear requests', () => {
		for (const t of [
			'parenting book under 300 pages',
			'something funny',
			'Recommend a thriller',
			'what should I read next?',
			'books like Project Hail Mary',
			'a sci-fi read under 400 pages',
			'anything short?'
		])
			expect(isClearRequest(t), t).toBe(true);
	});
	it('never matches plain titles, authors or short text', () => {
		for (const t of [
			'Project Hail Mary',
			'Andy Weir',
			'The Night Circus',
			'9780593135204',
			'Red Rising',
			'like',
			'a book',
			'300 pages'
		])
			expect(isClearRequest(t), t).toBe(false);
	});
});
