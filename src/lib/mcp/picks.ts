/** get_pick_history: picks shown before, for the "never suggest again" rules. */
import type { GetPickHistoryOutput } from '../contracts/mcp.ts';
import type { PickOutcome } from '../contracts/agentApi.ts';
import { fetchAll } from '../paging.ts';
import type { AppSettings } from './db.ts';
import { McpFailure } from './errors.ts';
import { optInt, type Input } from './input.ts';
import type { ToolContext } from './context.ts';

const OUTCOMES: PickOutcome[] = ['added', 'started', 'skipped', 'dismissed', 'swapped'];

export function buildPickHistory(
	rows: Record<string, unknown>[],
	app: AppSettings
): GetPickHistoryOutput {
	return {
		picks: rows.map((r) => ({
			setId: r.set_id as string,
			position: Number(r.position),
			title: r.title as string,
			author: (r.author as string) ?? null,
			openLibraryId: (r.open_library_id as string) ?? null,
			shownAt: r.shown_at as string,
			outcome: OUTCOMES.includes(r.outcome as PickOutcome) ? (r.outcome as PickOutcome) : null,
			outcomeAt: (r.outcome_at as string | null) ?? null,
			laterStatus:
				r.later_status === 'finished' || r.later_status === 'abandoned' ? r.later_status : null
		})),
		settings: { swapDays: app.swapDays, cooldownDays: app.cooldownDays }
	};
}

export async function getPickHistory(
	ctx: ToolContext,
	input: Input,
	now: Date = new Date()
): Promise<GetPickHistoryOutput> {
	const days = optInt(input, 'days', 1, 3650, 365);
	const since = new Date(now.getTime() - days * 86_400_000).toISOString();
	let rows: Record<string, unknown>[];
	try {
		rows = await fetchAll<Record<string, unknown>>((from, to) =>
			ctx.db
				.from('agent_picks')
				.select(
					'set_id,position,title,author,open_library_id,shown_at,outcome,outcome_at,later_status,id'
				)
				.gte('shown_at', since)
				.order('shown_at', { ascending: false })
				.order('position')
				.order('id')
				.range(from, to)
		);
	} catch (e) {
		console.error('mcp: agent_picks failed', String(e));
		throw new McpFailure('upstream', "Couldn't read past picks.");
	}
	return buildPickHistory(rows, ctx.app);
}
