// GENERATED from src/lib/matchJob.ts by scripts/sync-functions-shared.mjs. Do not edit.
/**
 * One batch of background cover matching, independent of where it runs. The
 * Supabase Edge Function (supabase/functions/reading-match-books) uses a copy
 * of this file; `npm run sync:functions` refreshes it and a test fails if the
 * copy drifts.
 *
 * Works through a person's books that have no cover and haven't been checked,
 * paced for Open Library (and the optional Google Books backup), until the
 * batch time budget runs out. Each book is saved as soon as it's checked, so
 * stopping anywhere loses nothing.
 */
import { matchPatch, pickMatch, type MatchableBook } from './matching.ts';
import type { BookResult } from './openlibrary.ts';

export interface PendingBook extends MatchableBook {
	id: string;
}

export interface MatchJobDeps {
	getPending(limit: number): Promise<PendingBook[]>;
	save(id: string, patch: ReturnType<typeof matchPatch>): Promise<void>;
	countPending(): Promise<number>;
	searchByIsbn(isbn: string): Promise<BookResult[]>;
	searchByTitleAuthor(title: string, author: string | null): Promise<BookResult[]>;
	/**
	 * Optional backup source (Google Books), tried only when Open Library has no
	 * confident match. `isbn` set → an ISBN lookup; otherwise title + author.
	 */
	searchBackup?(
		q: { isbn: string } | { title: string; author: string | null }
	): Promise<BookResult[]>;
	sleep(ms: number): Promise<void>;
	now(): number;
}

export interface MatchJobOptions {
	/** Stop starting new books after this long (ms). */
	budgetMs: number;
	/** Pause after each Open Library request (ms). */
	paceMs: number;
	/** Waits before retrying a failed Open Library request (ms). */
	retryDelaysMs?: number[];
	batchSize?: number;
}

export interface MatchJobResult {
	processed: number;
	covers: number;
	remaining: number;
	/** Set when Open Library kept failing; the batch stopped early without marking the book. */
	error?: string;
	/** Set when the backup source failed; it was skipped for the rest of the batch. */
	backupError?: string;
}

/**
 * The first match keeps its identity (an Open Library ID beats a Google one);
 * a later match only fills a missing cover or page count.
 */
function combine(a: BookResult | null, b: BookResult | null): BookResult | null {
	if (!a || !b) return a ?? b;
	return { ...a, coverUrl: a.coverUrl ?? b.coverUrl, pages: a.pages ?? b.pages };
}

export async function runMatchBatch(
	deps: MatchJobDeps,
	opts: MatchJobOptions
): Promise<MatchJobResult> {
	const started = deps.now();
	const delays = opts.retryDelaysMs ?? [5_000, 15_000];
	const books = await deps.getPending(opts.batchSize ?? 120);
	let processed = 0;
	let covers = 0;
	let backupError: string | undefined;

	// The backup is best effort: if it errors (quota, bad key), skip it for the
	// rest of the batch rather than stopping Open Library matching.
	async function backup(
		q: Parameters<NonNullable<MatchJobDeps['searchBackup']>>[0]
	): Promise<BookResult[]> {
		if (!deps.searchBackup || backupError) return [];
		try {
			return await deps.searchBackup(q);
		} catch (e) {
			backupError = (e as Error).message;
			return [];
		} finally {
			await deps.sleep(opts.paceMs);
		}
	}

	// Retries a lookup through transient failures (timeouts, rate limits).
	async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
		for (let attempt = 0; ; attempt++) {
			try {
				return await fn();
			} catch (e) {
				if (attempt >= delays.length) throw e;
				await deps.sleep(delays[attempt]);
			}
		}
	}

	try {
		for (const b of books) {
			if (deps.now() - started > opts.budgetMs) break;
			// Keep looking while the match so far has no cover: Open Library often
			// knows the book (by ISBN) but has no cover image for it.
			let match: BookResult | null = null;
			const found = () => !!match?.coverUrl;
			if (b.isbn) {
				match = pickMatch(b, await withRetry(() => deps.searchByIsbn(b.isbn!)), true);
				await deps.sleep(opts.paceMs);
			}
			if (!found()) {
				const next = pickMatch(
					b,
					await withRetry(() => deps.searchByTitleAuthor(b.title, b.author)),
					false
				);
				match = combine(match, next);
				await deps.sleep(opts.paceMs);
			}
			if (!found() && b.isbn)
				match = combine(match, pickMatch(b, await backup({ isbn: b.isbn }), true));
			if (!found())
				match = combine(
					match,
					pickMatch(b, await backup({ title: b.title, author: b.author }), false)
				);
			const patch = matchPatch(b, match, new Date(deps.now()).toISOString());
			await deps.save(b.id, patch);
			processed++;
			if (patch.cover_url) covers++;
		}
	} catch (e) {
		return {
			processed,
			covers,
			remaining: await deps.countPending(),
			error: (e as Error).message,
			...(backupError && { backupError })
		};
	}
	return {
		processed,
		covers,
		remaining: await deps.countPending(),
		...(backupError && { backupError })
	};
}
