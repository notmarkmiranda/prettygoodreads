/**
 * Runs one tool for one reader: refuses without a verified token, checks the
 * admin AI switch first, and turns failures into contract McpErrors.
 */
import type { McpError, McpToolName } from '../contracts/mcp.ts';
import { localToday } from '../progress.ts';
import type { ToolContext } from './context.ts';
import { loadAppSettings, type ReaderDb } from './db.ts';
import { McpFailure } from './errors.ts';
import type { Input } from './input.ts';
import { getCurrentBooks, getReadingHistory, getUpNext } from './library.ts';
import { getFinishTimeline } from './timeline.ts';
import { getBook, searchCandidates } from './candidates.ts';
import { getYearFacts } from './yearFacts.ts';
import { getPickHistory } from './picks.ts';
import { getDiscussions, getLibraryBook } from './discuss.ts';

export const TOOLS: Record<McpToolName, (ctx: ToolContext, input: Input) => Promise<unknown>> = {
	get_reading_history: getReadingHistory,
	get_current_books: (ctx) => getCurrentBooks(ctx),
	get_finish_timeline: getFinishTimeline,
	get_up_next: getUpNext,
	search_candidates: searchCandidates,
	get_book: getBook,
	get_year_facts: getYearFacts,
	get_pick_history: (ctx, input) => getPickHistory(ctx, input),
	get_library_book: getLibraryBook,
	get_discussions: getDiscussions
};

export const unauthorized = (): McpError => ({
	error: 'unauthorized',
	message: 'Sign in again: the access token is missing, expired or invalid.'
});

/**
 * `db` is null when the request had no verified token. Returns the tool's
 * output or an McpError; never throws.
 */
export async function runTool(
	name: McpToolName,
	db: ReaderDb | null,
	input: Input,
	opts: { today?: string; signal?: AbortSignal } = {}
): Promise<unknown> {
	if (!db) return unauthorized();
	try {
		const app = await loadAppSettings(db);
		if (!app?.aiEnabled) return { error: 'ai_disabled', message: 'AI features are turned off.' };
		const ctx: ToolContext = { db, app, today: opts.today ?? localToday(), signal: opts.signal };
		return await TOOLS[name](ctx, input);
	} catch (e) {
		if (e instanceof McpFailure) return { error: e.code, message: e.message } satisfies McpError;
		console.error(`mcp: ${name} failed`, e);
		return {
			error: 'upstream',
			message: 'Something went wrong. Try again shortly.'
		} satisfies McpError;
	}
}
