/**
 * One example of every contract shape, typed so the compiler checks it against
 * the contracts. contracts.spec.ts writes them to contracts/examples/*.json,
 * which the agent repo copies and tests its parsers against.
 *
 * Made-up sample data, not any reader's library.
 */
import { CARD_IDS, YEAR_FACTS_VERSION, type FactBook, type YearFacts } from './yearFacts.ts';
import type {
	GetBookOutput,
	GetCurrentBooksOutput,
	GetDiscussionsOutput,
	GetFinishTimelineOutput,
	GetLibraryBookOutput,
	GetPickHistoryOutput,
	GetReadingHistoryOutput,
	GetUpNextOutput,
	GetYearFactsOutput,
	McpError,
	SearchCandidatesOutput
} from './mcp.ts';
import type {
	PicksProgressEvent,
	DiscussRequest,
	DiscussResponse,
	PicksRequest,
	PicksResponse,
	RecapRequest,
	RecapResponse
} from './agentApi.ts';

const piranesi: FactBook = {
	id: '0b9d3a2e-1111-4c1a-9a00-000000000001',
	title: 'Piranesi',
	author: 'Susanna Clarke',
	pages: 272,
	coverUrl: 'https://covers.openlibrary.org/b/id/10520658-M.jpg',
	finishedOn: '2026-10-12',
	rating: 'up',
	daysTaken: 6,
	reread: false
};
const dungeon: FactBook = {
	id: '0b9d3a2e-1111-4c1a-9a00-000000000002',
	title: 'Dungeon Crawler Carl',
	author: 'Matt Dinniman',
	pages: 454,
	coverUrl: null,
	finishedOn: '2026-08-03',
	rating: 'up',
	daysTaken: 11,
	reread: false
};
const meh: FactBook = {
	id: '0b9d3a2e-1111-4c1a-9a00-000000000003',
	title: 'The Midnight Library',
	author: 'Matt Haig',
	pages: 304,
	coverUrl: null,
	finishedOn: '2026-03-20',
	rating: 'down',
	daysTaken: null,
	reread: false
};

const months = Array.from({ length: 12 }, (_, i) => ({
	month: i + 1,
	booksFinished: [1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0][i],
	finishedPages: [0, 0, 304, 0, 0, 0, 0, 454, 0, 272, 0, 0][i],
	loggedPages: [0, 0, 0, 0, 0, 0, 120, 334, 0, 649, 80, 40][i]
}));

export const yearFacts = {
	version: YEAR_FACTS_VERSION,
	year: 2026,
	cutoff: '2026-12-22',
	displayName: 'Mark',
	booksFinished: 4,
	finishedPages: 1030,
	booksWithoutPages: 1,
	estimatedLeftOut: 0,
	loggedPages: 1223,
	daysLogged: 41,
	months,
	busiestMonth: months[9],
	longestStreak: { days: 12, from: '2026-10-01', to: '2026-10-12' },
	busiestDay: { date: '2026-10-11', pages: 96 },
	favorite: piranesi,
	topAuthor: null,
	topTag: { tag: 'fantasy', books: 2 },
	didNotLand: meh,
	readerType: { id: 'sprinter', name: 'The Sprinter' },
	books: [
		piranesi,
		dungeon,
		meh,
		{
			...meh,
			id: '0b9d3a2e-1111-4c1a-9a00-000000000004',
			title: 'Untitled draft',
			author: null,
			pages: null,
			rating: null,
			finishedOn: '2026-01-05'
		}
	]
} satisfies YearFacts;

export const mcp = {
	error: { error: 'ai_disabled', message: 'AI features are turned off.' } satisfies McpError,
	get_reading_history: {
		books: [
			{
				id: piranesi.id,
				title: 'Piranesi',
				author: 'Susanna Clarke',
				pages: 272,
				tags: ['fantasy'],
				rating: 'up',
				isbn: '9781635575637',
				openLibraryId: '/works/OL20893680W',
				referredBy: 'Tyler',
				reread: false,
				status: 'finished',
				finishedOn: '2026-10-12',
				finishedOnEstimated: false,
				daysTaken: 6
			}
		],
		total: 1
	} satisfies GetReadingHistoryOutput,
	get_current_books: {
		books: [
			{
				id: '0b9d3a2e-1111-4c1a-9a00-000000000010',
				title: 'The Left Hand of Darkness',
				author: 'Ursula K. Le Guin',
				pages: 304,
				tags: ['science fiction'],
				rating: null,
				isbn: null,
				openLibraryId: '/works/OL59800W',
				referredBy: null,
				reread: false,
				startedOn: '2026-12-15',
				percent: 42,
				pagesLeft: 176,
				dueDate: null,
				goal: { type: 'date', date: '2027-01-04', pagesPerDay: null },
				goalStatus: 'on-track'
			}
		]
	} satisfies GetCurrentBooksOutput,
	get_finish_timeline: {
		months: [
			{ month: '2026-10', booksFinished: 1, finishedPages: 272 },
			{ month: '2026-11', booksFinished: 0, finishedPages: 0 },
			{ month: '2026-12', booksFinished: 0, finishedPages: 0 }
		],
		pace: { pagesPerDay: 38, source: 'logs', basis: 'from 4 books logged in Good Pages' }
	} satisfies GetFinishTimelineOutput,
	get_up_next: {
		books: [
			{
				id: '0b9d3a2e-1111-4c1a-9a00-000000000020',
				title: 'A Memory Called Empire',
				author: 'Arkady Martine',
				pages: 462,
				tags: ['science fiction'],
				rating: null,
				isbn: null,
				openLibraryId: null,
				referredBy: null,
				reread: false,
				rank: 1,
				hold: null
			}
		],
		total: 1,
		settings: { libraryHolds: false, loanDays: 21 }
	} satisfies GetUpNextOutput,
	search_candidates: {
		results: [
			{
				openLibraryId: '/works/OL17860744W',
				title: 'Jonathan Strange & Mr Norrell',
				author: 'Susanna Clarke',
				firstPublishYear: 2004,
				pages: 782,
				isbn: null,
				coverUrl: null,
				subjects: ['fantasy', 'magic'],
				inLibrary: false
			}
		]
	} satisfies SearchCandidatesOutput,
	get_book: {
		book: {
			openLibraryId: '/works/OL17860744W',
			title: 'Jonathan Strange & Mr Norrell',
			author: 'Susanna Clarke',
			firstPublishYear: 2004,
			pages: 782,
			isbn: null,
			coverUrl: null,
			subjects: ['fantasy', 'magic'],
			inLibrary: false,
			description: 'Two magicians revive English magic in the age of Napoleon.',
			descriptionSource: 'openlibrary'
		}
	} satisfies GetBookOutput,
	get_year_facts: { facts: yearFacts, frozen: true } satisfies GetYearFactsOutput,
	get_pick_history: {
		picks: [
			{
				setId: '6f1c2d3e-2222-4b2b-8b00-000000000001',
				position: 1,
				title: 'Jonathan Strange & Mr Norrell',
				author: 'Susanna Clarke',
				openLibraryId: '/works/OL17860744W',
				shownAt: '2026-12-20T18:04:00Z',
				outcome: 'skipped',
				outcomeAt: '2026-12-20T18:06:00Z',
				laterStatus: null
			}
		],
		settings: { swapDays: 14, cooldownDays: 56 }
	} satisfies GetPickHistoryOutput,
	get_library_book: {
		book: {
			id: '0b9d3a2e-1111-4c1a-9a00-000000000010',
			title: 'The Left Hand of Darkness',
			author: 'Ursula K. Le Guin',
			pages: 304,
			tags: ['science fiction'],
			rating: null,
			isbn: null,
			openLibraryId: '/works/OL59800W',
			referredBy: null,
			reread: false,
			status: 'reading',
			percent: 42,
			startedOn: '2026-12-15',
			finishedOn: null,
			firstPublishYear: 1969,
			description: 'An envoy visits a planet whose people have no fixed sex.',
			descriptionSource: 'openlibrary',
			subjects: ['science fiction', 'gender', 'diplomacy']
		}
	} satisfies GetLibraryBookOutput,
	get_discussions: {
		discussions: [
			{
				bookId: '0b9d3a2e-1111-4c1a-9a00-000000000010',
				title: 'The Left Hand of Darkness',
				author: 'Ursula K. Le Guin',
				updatedAt: '2026-12-28T20:15:00Z',
				messages: [
					{
						role: 'agent',
						text: "You're 42% in, so I'll keep to what's happened so far. A few questions to start:",
						at: '2026-12-28T20:14:00Z',
						questions: [
							'What did you make of Genly Ai as a narrator so far?',
							'How has the cold shaped the people you have met?',
							'Which idea about gender has surprised you most?'
						],
						traceId: '1d2e3f40-3333-4c3c-9c00-000000000004',
						spoilerLimitPercent: 42,
						grounded: false,
						reaction: 'up'
					},
					{
						role: 'reader',
						text: 'The narrator feels distant on purpose, I think.',
						at: '2026-12-28T20:15:00Z'
					}
				]
			}
		]
	} satisfies GetDiscussionsOutput
};

export const agent = {
	picksRequest: {
		kind: 'picks',
		trigger: 'finished',
		finishedBookId: piranesi.id,
		outcomes: [
			{
				traceId: '1d2e3f40-3333-4c3c-9c00-000000000001',
				setId: '6f1c2d3e-2222-4b2b-8b00-000000000001',
				position: 1,
				outcome: 'skipped',
				laterStatus: null,
				setReaction: 'up'
			}
		]
	} satisfies PicksRequest,
	picksResponse: {
		kind: 'picks',
		setId: '6f1c2d3e-2222-4b2b-8b00-000000000002',
		traceId: '1d2e3f40-3333-4c3c-9c00-000000000002',
		agentVersion: 'picks-v1',
		picks: [
			{
				position: 1,
				title: 'The Night Circus',
				author: 'Erin Morgenstern',
				pages: 387,
				openLibraryId: '/works/OL16161669W',
				isbn: null,
				coverUrl: null,
				reason:
					'You gave Piranesi a 😀 and finished it in 6 days; this is another quiet, strange world to get lost in.',
				paceNote: 'About 10 days at your pace',
				fromUpNext: false,
				bookId: null
			},
			{
				position: 2,
				title: 'A Memory Called Empire',
				author: 'Arkady Martine',
				pages: 462,
				openLibraryId: null,
				isbn: null,
				coverUrl: null,
				reason:
					"It's number 1 on your Up next shelf, and it's science fiction like The Left Hand of Darkness, which you're reading now.",
				paceNote: 'About 12 days at your pace',
				fromUpNext: true,
				bookId: '0b9d3a2e-1111-4c1a-9a00-000000000020'
			}
		],
		message: null
	} satisfies PicksResponse,
	recapRequest: { kind: 'recap', year: 2026 } satisfies RecapRequest,
	recapResponse: {
		kind: 'recap',
		year: 2026,
		traceId: '1d2e3f40-3333-4c3c-9c00-000000000003',
		agentVersion: 'recap-v1',
		cards: {
			bigNumber: {
				line: '4 books, 1,030 pages, and one very good October.',
				passedFactCheck: true
			},
			busiestMonth: { line: 'October was your month: 649 pages logged.', passedFactCheck: true },
			didNotLand: {
				line: 'The Midnight Library and you agreed to disagree.',
				passedFactCheck: true
			}
		},
		readerType: {
			name: 'The Sprinter',
			description: 'Short bursts, big finishes: your favorite took 6 days.'
		},
		order: null
	} satisfies RecapResponse,
	picksProgressCheck: {
		type: 'picks_progress',
		step: 'check',
		text: 'Checked 3 picks: 1 passed, 2 sent back',
		rejected: [
			{ title: 'Mistborn', reason: 'Ask said not by Brandon Sanderson' },
			{
				title: 'The Name of the Wind',
				reason: 'Ask said "short" (at most 300); this book has 662 pages'
			}
		],
		passed: 1,
		at: '2026-12-28T21:00:30Z'
	} satisfies PicksProgressEvent,
	discussOpenRequest: {
		kind: 'discuss',
		bookId: '0b9d3a2e-1111-4c1a-9a00-000000000010',
		message: null
	} satisfies DiscussRequest,
	discussRequest: {
		kind: 'discuss',
		bookId: '0b9d3a2e-1111-4c1a-9a00-000000000010',
		message: 'The narrator feels distant on purpose, I think.'
	} satisfies DiscussRequest,
	discussResponse: {
		kind: 'discuss',
		bookId: '0b9d3a2e-1111-4c1a-9a00-000000000010',
		traceId: '1d2e3f40-3333-4c3c-9c00-000000000005',
		agentVersion: 'discuss-v1',
		reply:
			'That distance seems deliberate: he reports like an envoy, not a friend. Has anyone in the story broken through it yet?',
		questions: [],
		knowledge: 'well',
		grounded: false,
		spoilerLimitPercent: 42
	} satisfies DiscussResponse
};

/** Every example by file name, for the JSON export. */
export const allExamples: Record<string, unknown> = {
	'year-facts': yearFacts,
	'card-ids': CARD_IDS,
	...Object.fromEntries(Object.entries(mcp).map(([k, v]) => [`mcp-${k.replaceAll('_', '-')}`, v])),
	'agent-picks-request': agent.picksRequest,
	'agent-picks-response': agent.picksResponse,
	'agent-recap-request': agent.recapRequest,
	'agent-recap-response': agent.recapResponse,
	'agent-picks-progress': agent.picksProgressCheck,
	'agent-discuss-open-request': agent.discussOpenRequest,
	'agent-discuss-request': agent.discussRequest,
	'agent-discuss-response': agent.discussResponse
};
