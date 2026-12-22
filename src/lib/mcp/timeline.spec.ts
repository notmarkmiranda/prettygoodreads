import { describe, expect, it } from 'vitest';
import { bookRow, fakeDb, APP_ON } from './fakeDb.ts';
import { toBookRow } from './db.ts';
import { buildFinishTimeline } from './timeline.ts';
import { runTool } from './run.ts';

describe('get_finish_timeline', () => {
	const books = [
		bookRow({ id: 'p', total_pages: 272, finished_on: '2026-10-12' }),
		bookRow({ id: 'q', total_pages: null, finished_on: '2026-10-20' }),
		bookRow({ id: 'e', total_pages: 900, finished_on: '2026-11-02', finished_on_estimated: true }),
		bookRow({ id: 'old', total_pages: 100, finished_on: '2026-09-30' }),
		bookRow({ id: 'a', status: 'abandoned', finished_on: '2026-12-01', total_pages: 50 })
	].map(toBookRow);

	it('counts real finishes per month, oldest first, zeros included', () => {
		const out = buildFinishTimeline(books, [], 3, '2026-12-22');
		expect(out.months).toEqual([
			{ month: '2026-10', booksFinished: 2, finishedPages: 272 },
			{ month: '2026-11', booksFinished: 0, finishedPages: 0 },
			{ month: '2026-12', booksFinished: 0, finishedPages: 0 }
		]);
		expect(out.pace).toBeNull();
	});

	it('adds the pace from logs', () => {
		const days = ['x', 'y', 'z', 'w'].map((id, i) => ({
			book_id: id,
			logged_on: `2026-12-0${i + 1}`,
			percent: 10,
			delta: 10,
			pages: 38
		}));
		const out = buildFinishTimeline(books, days, 1, '2026-12-22');
		expect(out.months).toEqual([{ month: '2026-12', booksFinished: 0, finishedPages: 0 }]);
		expect(out.pace).toEqual({
			pagesPerDay: 38,
			source: 'logs',
			basis: 'from 4 books logged in Good Pages'
		});
	});

	it('defaults to 24 months and checks the range', async () => {
		const { db } = fakeDb({ app_settings: [APP_ON], books: [], daily_progress: [] });
		const out = (await runTool('get_finish_timeline', db, {}, { today: '2026-12-22' })) as {
			months: { month: string }[];
		};
		expect(out.months).toHaveLength(24);
		expect(out.months[0].month).toBe('2025-01');
		expect(await runTool('get_finish_timeline', db, { months: 0 })).toMatchObject({
			error: 'bad_input'
		});
	});
});
