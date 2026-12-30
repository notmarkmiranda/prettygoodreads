import { afterEach, describe, expect, it, vi } from 'vitest';
import { mcp as examples } from '../contracts/examples.ts';
import { APP_ON, bookRow, fakeDb } from './fakeDb.ts';
import { runTool } from './run.ts';
import { bookIdInput, openLibraryDetails, toDiscussion } from './discuss.ts';

const A = '0b9d3a2e-1111-4c1a-9a00-000000000010';
const B = '0b9d3a2e-1111-4c1a-9a00-000000000011';
const TODAY = '2026-12-28';

/** Open Library answers: search by work key, works/<id>.json description, ISBN search. */
function stubOpenLibrary(opts: { down?: boolean } = {}) {
	const calls: string[] = [];
	vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
		const u = String(input instanceof Request ? input.url : input);
		calls.push(u);
		if (opts.down) throw new TypeError('network down');
		if (u.startsWith('https://openlibrary.org/search.json')) {
			const q = new URL(u).searchParams.get('q') ?? '';
			if (q.includes('OL59800W') || q.includes('isbn:9780441478125'))
				return Response.json({
					docs: [
						{
							key: '/works/OL59800W',
							title: 'The Left Hand of Darkness',
							author_name: ['Ursula K. Le Guin'],
							first_publish_year: 1969,
							subject: ['Science fiction', 'Gender', 'Diplomacy', 'Accessible book']
						}
					]
				});
			return Response.json({ docs: [] });
		}
		if (u.startsWith('https://openlibrary.org/works/OL59800W.json'))
			return Response.json({
				title: 'The Left Hand of Darkness',
				description: 'An envoy visits a planet whose people have no fixed sex.'
			});
		return new Response('not found', { status: 404 });
	});
	return calls;
}

afterEach(() => vi.unstubAllGlobals());

const reading = bookRow({
	id: A,
	title: 'The Left Hand of Darkness',
	author: 'Ursula K. Le Guin',
	total_pages: '304',
	status: 'reading',
	started_on: '2026-12-15',
	open_library_id: '/works/OL59800W',
	tags: ['science fiction']
});

describe('get_library_book', () => {
	it('returns the book with status, latest percent and Open Library details', async () => {
		stubOpenLibrary();
		const { db } = fakeDb({
			app_settings: [APP_ON],
			books: [reading],
			daily_progress: [
				{ book_id: A, logged_on: '2026-12-20', percent: '30.00', delta: '30', pages: 91 },
				{ book_id: A, logged_on: '2026-12-27', percent: '42.40', delta: '12.4', pages: 38 }
			]
		});
		const out = await runTool('get_library_book', db, { bookId: A }, { today: TODAY });
		expect(out).toEqual({
			book: {
				...examples.get_library_book.book,
				subjects: expect.arrayContaining(['science fiction', 'gender', 'diplomacy'])
			}
		});
	});

	it('0 for Up next (no start date), 100 for finished, where you stopped for abandoned', async () => {
		stubOpenLibrary();
		const rows = [
			bookRow({ id: A, status: 'up_next', started_on: '2026-12-01' }),
			bookRow({ id: B, status: 'finished', finished_on: '2026-12-20' }),
			bookRow({ id: '0b9d3a2e-1111-4c1a-9a00-000000000012', status: 'abandoned' })
		];
		const { db } = fakeDb({
			app_settings: [APP_ON],
			books: rows,
			daily_progress: [
				{
					book_id: '0b9d3a2e-1111-4c1a-9a00-000000000012',
					logged_on: '2026-03-01',
					percent: '17.6',
					delta: '17.6',
					pages: null
				}
			]
		});
		const get = async (bookId: string) =>
			((await runTool('get_library_book', db, { bookId })) as { book: Record<string, unknown> })
				.book;
		expect(await get(A)).toMatchObject({ status: 'up_next', percent: 0, startedOn: null });
		expect(await get(B)).toMatchObject({
			status: 'finished',
			percent: 100,
			finishedOn: '2026-12-20'
		});
		expect(await get('0b9d3a2e-1111-4c1a-9a00-000000000012')).toMatchObject({
			status: 'abandoned',
			percent: 18
		});
	});

	it("another reader's book (not visible) is not_found; a bad id is bad_input", async () => {
		stubOpenLibrary();
		const { db } = fakeDb({ app_settings: [APP_ON], books: [reading] });
		expect(await runTool('get_library_book', db, { bookId: B })).toMatchObject({
			error: 'not_found'
		});
		for (const bookId of [undefined, 'nope', 42, "1' or 1=1"]) {
			expect(await runTool('get_library_book', db, { bookId })).toMatchObject({
				error: 'bad_input'
			});
		}
	});

	it('still answers, with nulls, when Open Library is down', async () => {
		stubOpenLibrary({ down: true });
		const { db } = fakeDb({ app_settings: [APP_ON], books: [reading] });
		const out = (await runTool('get_library_book', db, { bookId: A })) as {
			book: Record<string, unknown>;
		};
		expect(out.book).toMatchObject({
			title: 'The Left Hand of Darkness',
			firstPublishYear: null,
			description: null,
			subjects: []
		});
	});

	it('a failed book read is upstream', async () => {
		const { db } = fakeDb({ app_settings: [APP_ON] }, { books: 'boom' });
		expect(await runTool('get_library_book', db, { bookId: A })).toEqual({
			error: 'upstream',
			message: "Couldn't read book."
		});
	});
});

describe('openLibraryDetails', () => {
	it('uses the ISBN when the book has no matched work', async () => {
		const calls = stubOpenLibrary();
		const d = await openLibraryDetails({
			open_library_id: null,
			external_id: null,
			isbn: '9780441478125'
		});
		expect(d.firstPublishYear).toBe(1969);
		expect(d.description).toContain('envoy');
		expect(calls.some((c) => c.includes('isbn%3A9780441478125'))).toBe(true);
	});

	it('asks nothing for a book without a work or ISBN', async () => {
		const calls = stubOpenLibrary();
		expect(
			await openLibraryDetails({ open_library_id: null, external_id: 'gr:123', isbn: null })
		).toEqual({ firstPublishYear: null, description: null, subjects: [] });
		expect(calls).toEqual([]);
	});
});

describe('get_discussions', () => {
	const msg = (i: number) => ({
		role: i % 2 ? 'reader' : 'agent',
		text: `message ${i}`,
		at: `2026-12-28T20:${String(i).padStart(2, '0')}:00Z`
	});
	const row = (bookId: string, updated: string, n: number, title = 'Book') => ({
		id: `d-${bookId}`,
		book_id: bookId,
		updated_at: updated,
		messages: Array.from({ length: n }, (_, i) => msg(i)),
		books: { title, author: 'Someone' }
	});

	it('with bookId: that whole discussion, or none yet', async () => {
		const { db } = fakeDb({
			app_settings: [APP_ON],
			discussions: [row(A, '2026-12-28T20:15:00Z', 10, 'Left Hand'), row(B, '2026-12-27', 2)]
		});
		const out = (await runTool('get_discussions', db, { bookId: A })) as {
			discussions: { bookId: string; title: string; messages: unknown[] }[];
		};
		expect(out.discussions).toHaveLength(1);
		expect(out.discussions[0]).toMatchObject({ bookId: A, title: 'Left Hand', author: 'Someone' });
		expect(out.discussions[0].messages).toHaveLength(10);
		const none = fakeDb({ app_settings: [APP_ON], discussions: [] }).db;
		expect(await runTool('get_discussions', none, { bookId: A })).toEqual({ discussions: [] });
	});

	it("keeps a reader's reaction on agent messages (and drops a bad one)", async () => {
		const r = row(A, '2026-12-30T10:00:00Z', 0);
		r.messages = [
			{ ...msg(0), traceId: 't0', reaction: 'down' },
			{ ...msg(1), reaction: 'up' },
			{ ...msg(2), reaction: 'sideways' }
		] as unknown as ReturnType<typeof msg>[];
		const { db } = fakeDb({ app_settings: [APP_ON], discussions: [r] });
		const out = (await runTool('get_discussions', db, { bookId: A })) as {
			discussions: { messages: Record<string, unknown>[] }[];
		};
		expect(out.discussions[0].messages).toEqual([
			{ ...msg(0), traceId: 't0', reaction: 'down' },
			msg(1),
			msg(2)
		]);
	});

	it('without bookId: newest first, limited, each trimmed to its last 6 messages', async () => {
		const ids = Array.from({ length: 8 }, (_, i) => `0b9d3a2e-1111-4c1a-9a00-00000000002${i}`);
		const { db } = fakeDb({
			app_settings: [APP_ON],
			discussions: ids.map((id, i) => row(id, `2026-12-2${i}T10:00:00Z`, 9))
		});
		const out = (await runTool('get_discussions', db, {})) as {
			discussions: { bookId: string; messages: { text: string }[] }[];
		};
		expect(out.discussions.map((d) => d.bookId)).toEqual(ids.slice(3).reverse());
		expect(out.discussions[0].messages.map((m) => m.text)).toEqual(
			[3, 4, 5, 6, 7, 8].map((i) => `message ${i}`)
		);
		const two = (await runTool('get_discussions', db, { limit: 2 })) as { discussions: unknown[] };
		expect(two.discussions).toHaveLength(2);
		expect(await runTool('get_discussions', db, { limit: 21 })).toMatchObject({
			error: 'bad_input'
		});
		expect(await runTool('get_discussions', db, { bookId: 'x' })).toMatchObject({
			error: 'bad_input'
		});
	});

	it('matches the contract example and drops malformed messages', () => {
		const ex = examples.get_discussions.discussions[0];
		const d = toDiscussion(
			{
				book_id: ex.bookId,
				updated_at: ex.updatedAt,
				messages: [...ex.messages, { role: 'system', text: 'x', at: ex.updatedAt }, null],
				books: { title: ex.title, author: ex.author }
			},
			null
		);
		expect(d).toEqual(ex);
	});

	it('keeps a valid spoiler limit and grounded flag, dropping invalid values (not the message)', () => {
		const ex = examples.get_discussions.discussions[0];
		const agentMsg = ex.messages.find((m) => m.role === 'agent')!;
		const d = toDiscussion(
			{
				book_id: ex.bookId,
				updated_at: ex.updatedAt,
				messages: [
					{ ...agentMsg, spoilerLimitPercent: 150, grounded: 'no' },
					{ ...agentMsg, spoilerLimitPercent: 12.5, grounded: true }
				],
				books: { title: ex.title, author: ex.author }
			},
			null
		);
		const { spoilerLimitPercent: _s, grounded: _g, ...bare } = agentMsg;
		expect(d.messages).toEqual([bare, { ...bare, grounded: true }]);
	});

	it('a failed read is upstream', async () => {
		const { db } = fakeDb({ app_settings: [APP_ON] }, { discussions: 'secret' });
		expect(await runTool('get_discussions', db, {})).toEqual({
			error: 'upstream',
			message: "Couldn't read discussions."
		});
	});
});

describe('bookIdInput', () => {
	it('accepts a UUID (lowercased), refuses anything else', () => {
		expect(bookIdInput({ bookId: A.toUpperCase() }, true)).toBe(A);
		expect(bookIdInput({}, false)).toBeNull();
		expect(() => bookIdInput({}, true)).toThrow(/required/);
	});
});
