import { describe, expect, it } from 'vitest';
import {
	blankChallengeForm,
	challengeToForm,
	draftToPrompt,
	formToChallenge
} from './challengeForm';

describe('challenge form', () => {
	it('turns a books form into a row, cleaning tag and person, books-only filters', () => {
		const v = {
			...blankChallengeForm('2026-12-01'),
			target: 30,
			tag: ' Sci-Fi ',
			referred_by: ' Tyler ',
			title: ' 30 books '
		};
		expect(formToChallenge(v)).toEqual({
			title: '30 books',
			kind: 'books',
			target: 30,
			starts_on: '2026-01-01',
			ends_on: '2026-12-31',
			tag: 'sci-fi',
			referred_by: 'Tyler'
		});
		expect(formToChallenge({ ...v, kind: 'pages' })).toMatchObject({
			tag: null,
			referred_by: null
		});
		expect(formToChallenge({ ...v, kind: 'checklist' })).toMatchObject({ target: null });
	});
	it('turns prompt drafts into rules', () => {
		expect(draftToPrompt({ text: ' Long one ', rule: 'pages', value: '500' })).toEqual({
			text: 'Long one',
			rule_min_pages: 500,
			rule_tag: null,
			rule_referred_by: null,
			book_id: null
		});
		expect(draftToPrompt({ text: 'Poetry', rule: 'tag', value: 'Poetry ' }).rule_tag).toBe(
			'poetry'
		);
		expect(draftToPrompt({ text: 'Mine', rule: 'none', value: 'ignored' }).rule_tag).toBeNull();
	});
	it('recognises preset periods when editing', () => {
		const c = {
			id: 'x',
			title: 't',
			kind: 'books' as const,
			target: 5,
			tag: null,
			referred_by: null
		};
		expect(
			challengeToForm({ ...c, starts_on: '2027-01-01', ends_on: '2027-12-31' }, '2026-12-01').period
		).toBe('next-year');
		expect(
			challengeToForm({ ...c, starts_on: '2027-01-01', ends_on: '2027-01-31' }, '2026-12-15').period
		).toBe('next-month');
		expect(
			challengeToForm({ ...c, starts_on: '2026-12-03', ends_on: '2027-01-31' }, '2026-12-15').period
		).toBe('custom');
	});
});
