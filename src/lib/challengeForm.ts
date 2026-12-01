/** Between the challenge form and database rows. */
import type { ChallengeFormValue, PromptDraft } from './components/ChallengeForm.svelte';
import type { ChallengeInput, PromptInput } from './data.ts';
import { monthPeriod, yearPeriod, type Challenge } from './challenges.ts';
import { normalizeTag } from './tags.ts';

export function blankChallengeForm(today: string): ChallengeFormValue {
	const p = yearPeriod(Number(today.slice(0, 4)));
	return {
		kind: 'books',
		period: 'this-year',
		...p,
		target: null,
		tag: '',
		referred_by: '',
		title: '',
		prompts: []
	};
}

export function formToChallenge(v: ChallengeFormValue): ChallengeInput {
	const books = v.kind === 'books';
	return {
		title: v.title.trim().slice(0, 120),
		kind: v.kind,
		target: v.kind === 'checklist' ? null : Math.round(v.target ?? 0),
		starts_on: v.starts_on,
		ends_on: v.ends_on,
		tag: books && normalizeTag(v.tag) ? normalizeTag(v.tag) : null,
		referred_by: books && v.referred_by.trim() ? v.referred_by.trim() : null
	};
}

export function draftToPrompt(p: PromptDraft): PromptInput {
	return {
		text: p.text.trim().slice(0, 200),
		rule_min_pages: p.rule === 'pages' ? Math.round(Number(p.value)) || null : null,
		rule_tag: p.rule === 'tag' ? normalizeTag(p.value) || null : null,
		rule_referred_by: p.rule === 'person' ? p.value.trim() || null : null,
		book_id: null
	};
}

/** Which preset (if any) a saved challenge's dates match, for editing. */
export function challengeToForm(c: Challenge, today: string): ChallengeFormValue {
	const y = Number(today.slice(0, 4));
	const m = Number(today.slice(5, 7));
	const same = (p: { starts_on: string; ends_on: string }) =>
		p.starts_on === c.starts_on && p.ends_on === c.ends_on;
	const period: ChallengeFormValue['period'] = same(yearPeriod(y))
		? 'this-year'
		: same(yearPeriod(y + 1))
			? 'next-year'
			: same(monthPeriod(y, m))
				? 'this-month'
				: same(monthPeriod(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1))
					? 'next-month'
					: 'custom';
	return {
		kind: c.kind,
		period,
		starts_on: c.starts_on,
		ends_on: c.ends_on,
		target: c.target,
		tag: c.tag ?? '',
		referred_by: c.referred_by ?? '',
		title: c.title,
		prompts: []
	};
}
