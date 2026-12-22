/** get_finish_timeline: books finished per month, plus the reader's pace. */
import type { GetFinishTimelineOutput } from '../contracts/mcp.ts';
import type { ISODate } from '../progress.ts';
import { loadBooks, loadProgress, type BookRow, type ProgressDay } from './db.ts';
import { optInt, type Input } from './input.ts';
import { monthKeys, monthsBefore, PACE_MONTHS, readerPace } from './pace.ts';
import type { ToolContext } from './context.ts';

export function buildFinishTimeline(
	books: BookRow[],
	days: ProgressDay[],
	months: number,
	today: ISODate
): GetFinishTimelineOutput {
	const keys = monthKeys(today, months);
	const byMonth = new Map(keys.map((k) => [k, { booksFinished: 0, finishedPages: 0 }]));
	for (const b of books) {
		// Estimated (Goodreads fallback) dates aren't real finishes: left out.
		if (b.status !== 'finished' || !b.finished_on || b.finished_on_estimated) continue;
		if (b.finished_on > today) continue;
		const m = byMonth.get(b.finished_on.slice(0, 7));
		if (!m) continue;
		m.booksFinished++;
		m.finishedPages += b.total_pages ?? 0;
	}
	return {
		months: keys.map((month) => ({ month, ...byMonth.get(month)! })),
		pace: readerPace(books, days, today)
	};
}

export async function getFinishTimeline(
	ctx: ToolContext,
	input: Input
): Promise<GetFinishTimelineOutput> {
	const months = optInt(input, 'months', 1, 120, 24);
	const [books, days] = await Promise.all([
		loadBooks(ctx.db, ['finished']),
		loadProgress(ctx.db, { since: monthsBefore(ctx.today, PACE_MONTHS) })
	]);
	return buildFinishTimeline(books, days, months, ctx.today);
}
