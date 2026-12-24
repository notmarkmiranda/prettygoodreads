/**
 * get_year_facts: the frozen facts of a saved Year in Pages recap, else the
 * facts computed up to the admin's cutoff with buildYearFacts, the same code
 * the app uses, so the numbers always match what the reader sees.
 */
import type { GetYearFactsOutput } from '../contracts/mcp.ts';
import type { YearFacts } from '../contracts/yearFacts.ts';
import { buildYearFacts, recapCutoff, savedFacts } from '../yearInPages.ts';
import { check, McpFailure } from './errors.ts';
import { optInt, type Input } from './input.ts';
import type { ToolContext } from './context.ts';
import { loadBooks, loadDisplayName, loadProgress } from './db.ts';

export async function getYearFacts(ctx: ToolContext, input: Input): Promise<GetYearFactsOutput> {
	if (input?.year === undefined) throw new McpFailure('bad_input', 'year is required.');
	const year = optInt(input, 'year', 2000, 2100, 0);

	const row = check(
		await ctx.db.from('year_recaps').select('status,facts').eq('year', year).maybeSingle(),
		'saved recaps'
	) as { status: unknown; facts: unknown } | null;
	const saved = savedFacts(row, year);
	if (saved) return { facts: saved, frozen: true };

	const cutoff = recapCutoff(year, ctx.today, ctx.app.recapCutoffMonth, ctx.app.recapCutoffDay);
	if (!cutoff) throw new McpFailure('not_found', `${year} hasn't started yet.`);

	const [books, days, displayName] = await Promise.all([
		loadBooks(ctx.db),
		loadProgress(ctx.db),
		loadDisplayName(ctx.db)
	]);
	const facts: YearFacts = buildYearFacts({ books, days, displayName }, year, cutoff);
	return { facts, frozen: false };
}
