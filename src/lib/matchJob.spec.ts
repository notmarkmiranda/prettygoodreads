import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runMatchBatch, type MatchJobDeps, type PendingBook } from './matchJob';
import type { BookResult } from './openlibrary';

const result = (title: string, author: string, cover = true): BookResult => ({
	externalId: `/works/${title}`,
	title,
	author,
	authors: [author],
	coverUrl: cover ? `https://covers.openlibrary.org/b/id/${title.length}-M.jpg` : null,
	pages: 300
});
const pending = (
	id: string,
	title: string,
	author: string,
	isbn: string | null = null
): PendingBook => ({
	id,
	title,
	author,
	isbn,
	cover_url: null,
	total_pages: null,
	open_library_id: null
});

function harness(books: PendingBook[], opts: { failTimes?: number; tick?: number } = {}) {
	let clock = 0;
	let failures = opts.failTimes ?? 0;
	const saved: Record<string, unknown> = {};
	const calls: string[] = [];
	const deps: MatchJobDeps = {
		getPending: async (limit) => books.filter((b) => !(b.id in saved)).slice(0, limit),
		save: async (id, patch) => void (saved[id] = patch),
		countPending: async () => books.filter((b) => !(b.id in saved)).length,
		searchByIsbn: async (isbn) => {
			calls.push(`isbn:${isbn}`);
			return isbn === '9780593135204' ? [result('Project Hail Mary', 'Andy Weir')] : [];
		},
		searchByTitleAuthor: async (title) => {
			calls.push(`title:${title}`);
			if (failures > 0) {
				failures--;
				throw new Error('Open Library search failed (503)');
			}
			if (title === 'The Wager') return [result('The Wager', 'David Grann')];
			if (title === 'The Martian') return [result('The Martian', 'Someone Else')];
			return [];
		},
		sleep: async (ms) => void (clock += ms),
		now: () => (clock += opts.tick ?? 0)
	};
	return { deps, saved, calls };
}

describe('runMatchBatch', () => {
	const books = [
		pending('a', 'Project Hail Mary', 'Andy Weir', '9780593135204'),
		pending('b', 'The Wager', 'David Grann'),
		pending('c', 'The Martian', 'Andy Weir'),
		pending('d', 'Obscure Zine', 'Nobody')
	];

	it('matches by ISBN, then title + author, refusing the wrong author', async () => {
		const { deps, saved, calls } = harness(books);
		const r = await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000 });
		expect(r).toEqual({ processed: 4, covers: 2, remaining: 0 });
		expect(calls[0]).toBe('isbn:9780593135204');
		expect(calls).not.toContain('title:Project Hail Mary'); // ISBN hit, no fallback needed
		expect(saved.c).toEqual({ ol_checked_at: expect.any(String) }); // wrong author: checked only
		expect(saved.b).toMatchObject({
			cover_url: expect.any(String),
			open_library_id: '/works/The Wager'
		});
	});

	it('stops at the time budget and reports what remains', async () => {
		const { deps } = harness(books);
		// A (ISBN hit: one request), B, C fit in 2.5s at 1s per request; D doesn't start.
		const r = await runMatchBatch(deps, { budgetMs: 2500, paceMs: 1000 });
		expect(r.processed).toBe(3);
		expect(r.remaining).toBe(1);
	});

	it('retries through a transient Open Library failure', async () => {
		const { deps, saved } = harness([books[1]], { failTimes: 2 });
		const r = await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000, retryDelaysMs: [5, 15] });
		expect(r).toEqual({ processed: 1, covers: 1, remaining: 0 });
		expect(saved.b).toBeDefined();
	});

	it('stops without marking the book when Open Library keeps failing', async () => {
		const { deps, saved } = harness([books[1], books[3]], { failTimes: 99 });
		const r = await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000, retryDelaysMs: [5, 15] });
		expect(r.processed).toBe(0);
		expect(r.remaining).toBe(2);
		expect(r.error).toMatch(/503/);
		expect(saved).toEqual({});
	});
});

describe('runMatchBatch with the Google Books backup', () => {
	const g = (title: string, author: string): BookResult => ({
		...result(title, author),
		externalId: `google:${title}`,
		coverUrl: `https://books.google.com/${title}`
	});

	it('tries the backup only when Open Library has no confident match', async () => {
		const { deps, saved, calls } = harness([
			pending('a', 'Project Hail Mary', 'Andy Weir', '9780593135204'),
			pending('s', 'Situated', 'Angela Duckworth', '9780000000002'),
			pending('m', 'The Martian', 'Andy Weir')
		]);
		deps.searchBackup = async (q) => {
			calls.push(`google:${JSON.stringify(q)}`);
			if ('isbn' in q) return q.isbn === '9780000000002' ? [g('Situated', 'Angela Duckworth')] : [];
			return q.title === 'The Martian' ? [g('The Martian', 'Andy Weir')] : [];
		};
		const r = await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000 });
		expect(r).toEqual({ processed: 3, covers: 3, remaining: 0 });
		// Situated: ISBN hit on Google (no title search); Martian: title search; Hail Mary: none.
		expect(calls.filter((c) => c.startsWith('google')).length).toBe(2);
		expect(saved.s).toEqual({
			ol_checked_at: expect.any(String),
			cover_url: 'https://books.google.com/Situated',
			total_pages: 300
		}); // a Google ID never goes into open_library_id
		expect(saved.m).toMatchObject({ cover_url: 'https://books.google.com/The Martian' });
	});

	it('keeps looking for a cover when Open Library knows the book but has none', async () => {
		const { deps, saved, calls } = harness([
			pending('n', 'No Cover Book', 'Ann Author', '9780000000019')
		]);
		deps.searchByIsbn = async (isbn) => {
			calls.push(`isbn:${isbn}`);
			return [{ ...result('No Cover Book', 'Ann Author', false), externalId: '/works/OLnc' }];
		};
		deps.searchBackup = async (q) => {
			calls.push(`google:${'isbn' in q ? 'isbn' : 'title'}`);
			return 'isbn' in q ? [{ ...g('No Cover Book', 'Ann Author'), pages: 999 }] : [];
		};
		const r = await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000 });
		expect(r.covers).toBe(1);
		expect(calls).toEqual(['isbn:9780000000019', 'title:No Cover Book', 'google:isbn']);
		expect(saved.n).toEqual({
			ol_checked_at: expect.any(String),
			cover_url: 'https://books.google.com/No Cover Book', // cover from Google
			open_library_id: '/works/OLnc', // identity from Open Library
			total_pages: 300 // Open Library's page count is kept
		});
	});

	it('still refuses a wrong author from the backup', async () => {
		const { deps, saved } = harness([pending('d', 'Obscure Zine', 'Nobody')]);
		deps.searchBackup = async () => [g('Obscure Zine', 'Somebody Else')];
		await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000 });
		expect(saved.d).toEqual({ ol_checked_at: expect.any(String) });
	});

	it('skips the backup for the rest of the batch after it errors, without stopping', async () => {
		let googleCalls = 0;
		const { deps, saved } = harness([
			pending('d', 'Obscure Zine', 'Nobody'),
			pending('e', 'Another Zine', 'Nobody')
		]);
		deps.searchBackup = async () => {
			googleCalls++;
			throw new Error('Google Books search failed (429)');
		};
		const r = await runMatchBatch(deps, { budgetMs: 1e9, paceMs: 1000 });
		expect(googleCalls).toBe(1);
		expect(r).toMatchObject({
			processed: 2,
			remaining: 0,
			backupError: expect.stringMatching(/429/)
		});
		expect(Object.keys(saved)).toEqual(['d', 'e']);
	});
});

describe('Edge Function shared copies', () => {
	// supabase/functions/_shared holds copies for Deno; they must match src/lib.
	for (const f of ['matching.ts', 'openlibrary.ts', 'matchJob.ts', 'googlebooks.ts', 'isbn.ts']) {
		it(`${f} is in sync (run npm run sync:functions)`, () => {
			const src = readFileSync(`src/lib/${f}`, 'utf8');
			const copy = readFileSync(`supabase/functions/_shared/${f}`, 'utf8');
			expect(copy.replace(/^\/\/ GENERATED[^\n]*\n/, '')).toBe(src);
		});
	}
});
