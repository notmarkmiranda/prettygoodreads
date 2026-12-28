/**
 * MCP isolation test against a throwaway local Supabase stack (CI job "MCP
 * isolation" in .github/workflows/check.yml). Skipped unless MCP_INTEGRATION=1.
 *
 * Two made-up readers sign up with the local stack's public key and add a few
 * books under their own sign-in. The real MCP handler then runs every tool as
 * each reader, with real token checks and the real per-request client, and the
 * test asserts that neither ever sees the other's rows. It also checks the
 * 'unauthorized' answer and the admin AI switch (flipped by a local admin that
 * the CI job creates). Only public keys are used here.
 *
 * Env: MCP_TEST_SUPABASE_URL, MCP_TEST_ANON_KEY, MCP_TEST_ADMIN_EMAIL,
 * MCP_TEST_ADMIN_PASSWORD.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { MCP_TOOL_NAMES, type McpToolName } from '../contracts/mcp.ts';
import { yearFacts } from '../contracts/examples.ts';
import { addDays, localToday } from '../progress.ts';
import { bookKey } from './bookKey.ts';
import { goodPagesMcpHandler } from './server.ts';

const RUN = process.env.MCP_INTEGRATION === '1';
const url = process.env.MCP_TEST_SUPABASE_URL ?? '';
const anonKey = process.env.MCP_TEST_ANON_KEY ?? '';
const today = localToday();
const YEAR = Number(today.slice(0, 4));

interface Reader {
	name: 'Alpha' | 'Bravo';
	email: string;
	client: SupabaseClient;
	token: string;
	bookIds: string[];
}

const anon = () =>
	createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function signUp(email: string, password: string) {
	const client = anon();
	const { data, error } = await client.auth.signUp({ email, password });
	if (error) throw new Error(`sign up ${email}: ${error.message}`);
	if (!data.session) throw new Error(`sign up ${email}: no session (email confirmations on?)`);
	return { client, token: data.session.access_token };
}

async function signIn(email: string, password: string) {
	const client = anon();
	const { data, error } = await client.auth.signInWithPassword({ email, password });
	if (error || !data.session) throw new Error(`sign in ${email}: ${error?.message}`);
	return { client, token: data.session.access_token };
}

function ok<T>(res: { data: T; error: { message: string } | null }, what: string): T {
	if (res.error) throw new Error(`${what}: ${res.error.message}`);
	return res.data;
}

/** A few made-up books for one reader, added under their own sign-in. */
async function seed(r: Reader) {
	const db = r.client.schema('reading');
	const n = r.name;
	const books = ok(
		await db
			.from('books')
			.insert(
				[
					{
						title: `${n} Finished`,
						author: `Ann ${n}`,
						total_pages: 200,
						status: 'finished',
						started_on: addDays(today, -20),
						finished_on: addDays(today, -10),
						isbn: n === 'Alpha' ? '9780000000002' : '9780000000019',
						open_library_id: `/works/OL${n === 'Alpha' ? 1 : 2}W`,
						tags: [n.toLowerCase()],
						rating: 'up'
					},
					{
						title: `${n} Reading`,
						author: `Ann ${n}`,
						total_pages: 300,
						status: 'reading',
						started_on: addDays(today, -5),
						goal_type: 'date',
						goal_date: addDays(today, 10),
						due_date: addDays(today, 12)
					},
					{ title: `${n} Up Next`, author: `Ann ${n}`, status: 'up_next', hold_status: 'ready' },
					// Only Alpha has Piranesi: search_candidates marks it for Alpha alone.
					...(n === 'Alpha'
						? [{ title: 'Piranesi', author: 'Susanna Clarke', status: 'abandoned' as const }]
						: [])
					// Rows differ in columns: leave the missing ones to their defaults.
				],
				{ defaultToNull: false }
			)
			.select('id,title'),
		`${n} books`
	) as { id: string; title: string }[];
	r.bookIds = books.map((b) => b.id);
	const byTitle = (t: string) => books.find((b) => b.title === `${n} ${t}`)!.id;

	ok(
		await db.from('logs').insert([
			{ book_id: byTitle('Finished'), logged_on: addDays(today, -20), percent: 40 },
			{ book_id: byTitle('Finished'), logged_on: addDays(today, -10), percent: 100 },
			{ book_id: byTitle('Reading'), logged_on: addDays(today, -4), percent: 20 },
			{ book_id: byTitle('Reading'), logged_on: addDays(today, -1), percent: 35 }
		]),
		`${n} logs`
	);
	ok(await db.from('settings').insert({ library_holds: true, loan_days: 14 }), `${n} settings`);
	ok(
		await db.from('agent_picks').insert({
			set_id: crypto.randomUUID(),
			position: 1,
			trigger: 'ask',
			title: `${n} Pick`,
			author: `Pat ${n}`,
			reason: `Because ${n} likes it.`,
			trace_id: `trace-${n}`,
			agent_version: 'test',
			outcome: 'skipped'
		}),
		`${n} pick`
	);
	ok(
		await db.from('discussions').insert({
			book_id: byTitle('Reading'),
			messages: [
				{ role: 'agent', text: `Welcome, ${n}.`, at: new Date().toISOString(), questions: ['Q?'] },
				{ role: 'reader', text: `${n} thinks so.`, at: new Date().toISOString() }
			]
		}),
		`${n} discussion`
	);
	ok(
		await db.from('year_recaps').insert({
			year: YEAR,
			cutoff: today,
			facts: { ...yearFacts, year: YEAR, displayName: n },
			status: 'ready'
		}),
		`${n} recap`
	);
}

const handler = goodPagesMcpHandler(() => ({ url, anonKey }));
let rpcId = 0;

async function call(name: McpToolName, args: Record<string, unknown>, token?: string) {
	const res = await handler(
		new Request('http://localhost/api/mcp', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				...(token ? { Authorization: `Bearer ${token}` } : {})
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: ++rpcId,
				method: 'tools/call',
				params: { name, arguments: args }
			})
		})
	);
	const text = await res.text();
	const json = text.startsWith('{') ? text : (text.match(/^data: (.*)$/m)?.[1] ?? text);
	const body = JSON.parse(json);
	if (!body.result) throw new Error(`${name}: ${json}`);
	return body.result.structuredContent as Record<string, unknown>;
}

/** Each tool's arguments for a reader (get_library_book and get_discussions name their own book). */
const ARGS = (r?: Reader): Record<McpToolName, Record<string, unknown>> => ({
	get_reading_history: {},
	get_current_books: {},
	get_finish_timeline: { months: 3 },
	get_up_next: {},
	search_candidates: { query: 'piranesi' },
	get_book: { openLibraryId: '/works/OL3W' },
	get_year_facts: { year: YEAR },
	get_pick_history: {},
	// The Reading book (index 1): no Open Library work, so no outside calls.
	get_library_book: { bookId: r?.bookIds[1] ?? '00000000-0000-4000-8000-000000000000' },
	get_discussions: {}
});

// Open Library is stubbed so the test only depends on the local stack.
const realFetch = globalThis.fetch;
const OL_DOC = {
	key: '/works/OL3W',
	title: 'Piranesi',
	author_name: ['Susanna Clarke'],
	number_of_pages_median: 272,
	first_publish_year: 2020
};

describe.skipIf(!RUN)('MCP isolation (local Supabase)', () => {
	const readers: Reader[] = [];
	let admin: { client: SupabaseClient; token: string };

	beforeAll(async () => {
		if (!url || !anonKey)
			throw new Error('MCP_TEST_SUPABASE_URL and MCP_TEST_ANON_KEY must be set');
		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const u = String(input instanceof Request ? input.url : input);
			if (u.startsWith('https://openlibrary.org/search.json'))
				return Response.json({ docs: [OL_DOC] });
			if (u.startsWith('https://openlibrary.org/works/OL3W.json'))
				return Response.json({ title: 'Piranesi', description: 'A house of endless halls.' });
			if (u.includes('openlibrary.org')) return new Response('not found', { status: 404 });
			return realFetch(input, init);
		});
		const stamp = Date.now();
		for (const name of ['Alpha', 'Bravo'] as const) {
			const email = `${name.toLowerCase()}-${stamp}@example.test`;
			const { client, token } = await signUp(email, `pw-${name}-${stamp}`);
			const r: Reader = { name, email, client, token, bookIds: [] };
			await seed(r);
			readers.push(r);
		}
		admin = await signIn(process.env.MCP_TEST_ADMIN_EMAIL!, process.env.MCP_TEST_ADMIN_PASSWORD!);
	}, 60_000);

	afterAll(async () => {
		// Leave the switch on, whatever happened.
		if (admin)
			await admin.client
				.schema('reading')
				.from('app_settings')
				.update({ ai_enabled: true })
				.eq('id', true);
		vi.unstubAllGlobals();
	});

	it('row rules hold for the readers themselves', async () => {
		const [a, b] = readers;
		const seen = ok(await a.client.schema('reading').from('books').select('id'), 'books') as {
			id: string;
		}[];
		expect(seen.map((x) => x.id).sort()).toEqual([...a.bookIds].sort());
		expect(seen.some((x) => b.bookIds.includes(x.id))).toBe(false);
	});

	for (const tool of MCP_TOOL_NAMES) {
		it(`${tool}: each reader sees only their own rows`, async () => {
			for (const [me, other] of [readers, [...readers].reverse()]) {
				const out = await call(tool, ARGS(me)[tool], me.token);
				expect(out.error, JSON.stringify(out)).toBeUndefined();
				const text = JSON.stringify(out);
				expect(text).not.toContain(other.name);
				for (const id of other.bookIds) expect(text).not.toContain(id);
			}
		});
	}

	it('each reader does see their own rows', async () => {
		for (const me of readers) {
			const n = me.name;
			const history = await call('get_reading_history', {}, me.token);
			expect(JSON.stringify(history)).toContain(`${n} Finished`);
			const current = (await call('get_current_books', {}, me.token)) as {
				books: { title: string; dueDate: string | null; percent: number }[];
			};
			expect(current.books).toHaveLength(1);
			expect(current.books[0]).toMatchObject({
				title: `${n} Reading`,
				percent: 35,
				dueDate: addDays(today, 12)
			});
			const upNext = (await call('get_up_next', {}, me.token)) as {
				books: { title: string; rank: number | null }[];
				settings: { libraryHolds: boolean; loanDays: number };
			};
			expect(upNext.books.map((b) => [b.title, b.rank])).toEqual([[`${n} Up Next`, null]]);
			expect(upNext.settings).toEqual({ libraryHolds: true, loanDays: 14 });
			const timeline = (await call('get_finish_timeline', { months: 3 }, me.token)) as {
				months: { booksFinished: number; finishedPages: number }[];
			};
			expect(timeline.months.reduce((s, m) => s + m.booksFinished, 0)).toBe(1);
			expect(timeline.months.reduce((s, m) => s + m.finishedPages, 0)).toBe(200);
			const picks = (await call('get_pick_history', {}, me.token)) as {
				picks: { title: string }[];
			};
			expect(picks.picks.map((p) => p.title)).toEqual([`${n} Pick`]);
			const facts = (await call('get_year_facts', { year: YEAR }, me.token)) as {
				facts: { displayName: string };
				frozen: boolean;
			};
			expect(facts).toMatchObject({ facts: { displayName: n }, frozen: true });
		}
	});

	it("Discuss tools: your own book and discussion, never the other reader's", async () => {
		for (const [me, other] of [readers, [...readers].reverse()]) {
			const own = (await call('get_library_book', { bookId: me.bookIds[1] }, me.token)) as {
				book: { title: string; status: string; percent: number };
			};
			expect(own.book).toMatchObject({
				title: `${me.name} Reading`,
				status: 'reading',
				percent: 35
			});
			for (const bookId of other.bookIds) {
				expect(await call('get_library_book', { bookId }, me.token)).toMatchObject({
					error: 'not_found'
				});
				expect(await call('get_discussions', { bookId }, me.token)).toEqual({ discussions: [] });
			}
			const mine = (await call('get_discussions', { bookId: me.bookIds[1] }, me.token)) as {
				discussions: { title: string; messages: { text: string }[] }[];
			};
			expect(mine.discussions).toHaveLength(1);
			expect(mine.discussions[0].title).toBe(`${me.name} Reading`);
			expect(mine.discussions[0].messages.map((m) => m.text)).toEqual([
				`Welcome, ${me.name}.`,
				`${me.name} thinks so.`
			]);
			const recent = (await call('get_discussions', {}, me.token)) as { discussions: unknown[] };
			expect(recent.discussions).toHaveLength(1);
		}
	});

	it("a reader can't save a discussion on someone else's book", async () => {
		const [a, b] = readers;
		const { error } = await a.client
			.schema('reading')
			.from('discussions')
			.insert({ book_id: b.bookIds[0], messages: [] });
		expect(error).not.toBeNull();
	});

	it('marks inLibrary from the caller’s own library only', async () => {
		const [a, b] = readers;
		const forA = (await call('search_candidates', { query: 'piranesi' }, a.token)) as {
			results: { inLibrary: boolean }[];
		};
		const forB = (await call('search_candidates', { query: 'piranesi' }, b.token)) as {
			results: { inLibrary: boolean }[];
		};
		expect(forA.results[0].inLibrary).toBe(true);
		expect(forB.results[0].inLibrary).toBe(false);
	});

	it('bookKey matches reading.book_key in the database', async () => {
		const db = readers[0].client.schema('reading');
		const samples: [string | null, string | null][] = [
			['Piranesi (Piranesi #1)', 'Susanna Clarke'],
			['Sapiens: A Brief History', 'Harari, Yuval Noah'],
			["Ender's Game", 'Orson Scott Card '],
			['Cien años de soledad', 'Gabriel García Márquez'],
			['Title\n: sub', 'A B'],
			['Piranesi', null],
			[null, 'Clarke'],
			['', '']
		];
		for (const [t, a] of samples) {
			const fromDb = ok(await db.rpc('book_key', { p_title: t, p_author: a }), 'book_key');
			expect(bookKey(t, a), `${t} / ${a}`).toBe(fromDb);
		}
	});

	it("answers 'unauthorized' without a valid token", async () => {
		const forged = readers[0].token.slice(0, -4) + 'abcd';
		for (const tool of MCP_TOOL_NAMES) {
			const args = ARGS(readers[0])[tool];
			expect(await call(tool, args)).toMatchObject({ error: 'unauthorized' });
			expect(await call(tool, args, 'not-a-token')).toMatchObject({ error: 'unauthorized' });
			expect(await call(tool, args, forged)).toMatchObject({ error: 'unauthorized' });
		}
	});

	it("answers 'ai_disabled' for every tool when an admin turns AI off", async () => {
		const settings = (c: SupabaseClient) => c.schema('reading').from('app_settings');
		// A reader can't flip the switch: the update matches no row they may change.
		const tried = ok(
			await settings(readers[0].client).update({ ai_enabled: false }).eq('id', true).select('id'),
			'reader update'
		) as unknown[];
		expect(tried).toHaveLength(0);

		const flipped = ok(
			await settings(admin.client)
				.update({ ai_enabled: false })
				.eq('id', true)
				.select('ai_enabled'),
			'admin update'
		) as { ai_enabled: boolean }[];
		expect(flipped).toEqual([{ ai_enabled: false }]);
		try {
			for (const r of readers) {
				for (const tool of MCP_TOOL_NAMES) {
					expect(await call(tool, ARGS(r)[tool], r.token)).toEqual({
						error: 'ai_disabled',
						message: 'AI features are turned off.'
					});
				}
			}
		} finally {
			ok(await settings(admin.client).update({ ai_enabled: true }).eq('id', true), 'admin restore');
		}
		expect(await call('get_up_next', {}, readers[0].token)).not.toHaveProperty('error');
	});
});
