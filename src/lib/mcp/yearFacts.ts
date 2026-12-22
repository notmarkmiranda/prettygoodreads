/** get_year_facts: the frozen facts of a saved Year in Pages recap. */
import type { GetYearFactsOutput } from '../contracts/mcp.ts';
import type { YearFacts } from '../contracts/yearFacts.ts';
import { check, McpFailure } from './errors.ts';
import { optInt, type Input } from './input.ts';
import type { ToolContext } from './context.ts';

export async function getYearFacts(ctx: ToolContext, input: Input): Promise<GetYearFactsOutput> {
	if (input?.year === undefined) throw new McpFailure('bad_input', 'year is required.');
	const year = optInt(input, 'year', 2000, 2100, 0);
	const row = check(
		await ctx.db
			.from('year_recaps')
			.select('facts')
			.eq('year', year)
			.eq('status', 'ready')
			.maybeSingle(),
		'saved recaps'
	) as { facts: YearFacts } | null;
	if (row?.facts) return { facts: row.facts, frozen: true };
	// TODO(year-in-pages): once buildYearFacts (src/lib/yearInPages.ts, branch
	// claude/year-in-pages) is merged, compute the facts up to the cutoff here
	// and return them with frozen: false, so numbers match the app.
	throw new McpFailure('not_found', `No finished Year in Pages recap for ${year} yet.`);
}
