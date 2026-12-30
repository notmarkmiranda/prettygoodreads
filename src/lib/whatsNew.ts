/**
 * "What's new": the reader-facing changelog at /whats-new, newest first.
 * Add an entry with every change readers will notice, in plain words; leave
 * out admin-only and behind-the-scenes work. A test keeps it in order.
 */
import type { ISODate } from './progress.ts';

export interface WhatsNewEntry {
	date: ISODate;
	title: string;
	items: string[];
}

export const WHATS_NEW: WhatsNewEntry[] = [
	{
		date: '2026-12-30',
		title: 'Rate book club replies',
		items: ['Give book club replies a 👍 or 👎. Tap it again to take it back.']
	},
	{
		date: '2026-12-28',
		title: 'Discuss any book',
		items: [
			'Tap Discuss on any book for a book club conversation about it, with a few questions to get started.',
			"It stays spoiler-free up to where you are, and talks about themes before you've even started.",
			'Your conversation is saved, so you can pick it up where you left off.',
			"Pick up where you left off: when you've read further, the book club checks in with new questions.",
			'Watch picks being found: see what the book club searched and which books it turned down, and why.',
			'Your 2026 in Pages now notes books you finish after your recap, like "Since your recap: 2 more books finished".'
		]
	},
	{
		// Ships with the AI features; set to the day it goes live.
		date: '2026-12-23',
		title: 'Picks for you, and Your 2026 in Pages',
		items: [
			'Three books to read next, each with a reason from your own reading. They show up after you finish a book, on Home, and on Add book.',
			'Ask for something specific from the Add book search, like "something under 300 pages".',
			'Tell us if the picks were good with a thumbs up or down.',
			'Your 2026 in Pages: your reading year as a set of cards you can tap through and share. Past years are on the Stats page.',
			'The cards in your 2026 in Pages are written by AI from your own reading facts, and every line is checked against them. React to any card with 😀 or ☹️.',
			'Picks use your reading history to suggest books. Books finished on a guessed date (some Goodreads imports) are left out of your year.'
		]
	},
	{
		date: '2026-12-22',
		title: 'Easier dates',
		items: ["Dates use your phone's own date picker."]
	},
	{
		date: '2026-12-20',
		title: 'A welcome tour and a smarter Goodreads import',
		items: [
			'New readers get a short welcome tour (replay it from Settings).',
			'The Goodreads import is smarter about what to bring in.',
			'Send feedback from Settings.'
		]
	},
	{
		date: '2026-12-16',
		title: 'An About page',
		items: ['See what Good Pages is about, with real book covers.']
	},
	{
		date: '2026-12-15',
		title: 'Share any book',
		items: [
			'Book links open a public page with a cover and description, even for people without an account.',
			'On wide screens, navigation moves to the top.'
		]
	},
	{
		date: '2026-12-14',
		title: 'Ratings',
		items: [
			'Rate finished and abandoned books ☹️ 😐 😀, and see how other readers rated a book.',
			'Filter your Library by rating.'
		]
	},
	{
		date: '2026-12-13',
		title: 'Plan ahead',
		items: [
			'Schedule a book to start on a later day.',
			'The Stats chart has Week, Month, 6 months and All, with an average line.'
		]
	},
	{
		date: '2026-12-03',
		title: 'Recommend a book',
		items: [
			'Send a friend a link to recommend a book; they can add it in one tap.',
			'Tags are suggested from a book’s subjects.'
		]
	}
];
