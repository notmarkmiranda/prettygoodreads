import { describe, expect, it } from 'vitest';
import { bookRow, fakeDb, APP_ON } from './fakeDb.ts';
import { toBookRow } from './db.ts';
import { buildCurrentBooks, buildReadingHistory, buildUpNext } from './library.ts';
import { runTool } from './run.ts';
import { mcp as examples } from '../contracts/examples.ts';

const TODAY = '2026-12-22';

describe('get_reading_history', () => {
	const books = [
		bookRow({
			id: 'p',
			title: 'Piranesi',
			author: 'Susanna Clarke',
			total_pages: '272',
			tags: ['fantasy'],
			rating: 'up',
			isbn: '9781635575637',
			open_library_id: '/works/OL20893680W',
			referred_by: 'Tyler',
			started_on: '2026-10-07',
			finished_on: '2026-10-12'
		}),
		bookRow({ id: 'g', title: 'Imported', started_on: '2019-05-01', finished_on: '2019-05-01' }),
		bookRow({
			id: 'e',
			title: 'Estimated',
			started_on: '2026-03-01',
			finished_on: '2026-03-05',
			finished_on_estimated: true
		}),
		bookRow({ id: 'a', title: 'Dropped', status: 'abandoned', finished_on: null }),
		bookRow({ id: 'r', title: 'Reading now', status: 'reading' }),
		bookRow({
			id: 'x',
			title: 'Reread',
			reread_of: 'p',
			external_id: '/works/OL1W',
			started_on: '2026-11-01',
			finished_on: '2026-11-01'
		})
	].map(toBookRow);
	const days = [
		{ book_id: 'p', logged_on: '2026-10-07', percent: 20, delta: 20, pages: 54.4 },
		{ book_id: 'p', logged_on: '2026-10-12', percent: 100, delta: 80, pages: 217.6 },
		{ book_id: 'e', logged_on: '2026-03-02', percent: 100, delta: 100, pages: null },
		{ book_id: 'x', logged_on: '2026-11-01', percent: 100, delta: 100, pages: null }
	];

	it('matches the contract example for a finished book', () => {
		const out = buildReadingHistory(books, days, { since: '2026-10-01', limit: 1 }, TODAY);
		expect(out.total).toBe(2);
		// The reread (finished later) comes first; with limit 1 it's the only one shown.
		expect(out.books.map((b) => b.id)).toEqual(['x']);
		const all = buildReadingHistory(books, days, { since: '2026-10-12', limit: 5 }, TODAY);
		expect(all.books.find((b) => b.id === 'p')).toEqual({
			...examples.get_reading_history.books[0],
			id: 'p'
		});
	});

	it('lists finished and abandoned books, most recent first, with honest days taken', () => {
		const out = buildReadingHistory(books, days, { since: null, limit: 500 }, TODAY);
		expect(out.books.map((b) => [b.id, b.status, b.daysTaken])).toEqual([
			['x', 'finished', 1],
			['p', 'finished', 6],
			['e', 'finished', null], // estimated date
			['g', 'finished', null], // no logs: start date is a stand-in
			['a', 'abandoned', null]
		]);
		const x = out.books[0];
		expect(x.reread).toBe(true);
		expect(x.openLibraryId).toBe('/works/OL1W');
		expect(out.books[2].finishedOnEstimated).toBe(true);
	});
});

describe('get_current_books', () => {
	const book = bookRow({
		id: 'l',
		title: 'The Left Hand of Darkness',
		author: 'Ursula K. Le Guin',
		total_pages: 304,
		tags: ['science fiction'],
		open_library_id: '/works/OL59800W',
		status: 'reading',
		started_on: '2026-12-15',
		goal_type: 'date',
		goal_date: '2027-01-04',
		due_date: '2027-01-05'
	});
	const days = [{ book_id: 'l', logged_on: '2026-12-21', percent: 35, delta: 35, pages: 106.4 }];

	it('computes percent, pages left and goal status with progress.ts', () => {
		const out = buildCurrentBooks(
			[toBookRow(book)],
			days,
			{ libraryHolds: false, loanDays: 21 },
			'2026-12-22'
		);
		expect(out.books).toHaveLength(1);
		expect(out.books[0]).toMatchObject({
			id: 'l',
			startedOn: '2026-12-15',
			percent: 35,
			pagesLeft: 198,
			dueDate: null,
			goal: { type: 'date', date: '2027-01-04', pagesPerDay: null },
			goalStatus: 'on-track'
		});
	});

	it('shows the due date only with library holds on, and pace goals in pages', () => {
		const paced = toBookRow({ ...book, goal_type: 'pace', goal_date: null, goal_pace: '5.00' });
		const out = buildCurrentBooks([paced], [], { libraryHolds: true, loanDays: 21 }, TODAY);
		expect(out.books[0].dueDate).toBe('2027-01-05');
		expect(out.books[0].goal).toEqual({ type: 'pace', date: null, pagesPerDay: 15 });
		expect(out.books[0].goalStatus).toBe('behind');
		expect(out.books[0].percent).toBe(0);
	});

	it('reads books, progress and settings through the reader client', async () => {
		const { db, log } = fakeDb({
			app_settings: [APP_ON],
			books: [book, bookRow({ id: 'f', status: 'finished' })],
			daily_progress: days,
			settings: [{ library_holds: true, loan_days: 14 }]
		});
		const out = (await runTool('get_current_books', db, {}, { today: TODAY })) as {
			books: { id: string; dueDate: string | null }[];
		};
		expect(out.books.map((b) => [b.id, b.dueDate])).toEqual([['l', '2027-01-05']]);
		expect(log[0]).toMatch(/^app_settings: select ai_enabled/);
	});
});

describe('get_up_next', () => {
	const shelf = [
		bookRow({ id: 'u2', title: 'Second', status: 'up_next', up_next_rank: 3 }),
		bookRow({ id: 'u1', title: 'First', status: 'up_next', up_next_rank: 1 }),
		bookRow({
			id: 'h',
			title: 'Ready hold',
			status: 'up_next',
			up_next_rank: 2,
			hold_status: 'ready',
			hold_position: null
		}),
		bookRow({
			id: 'w',
			title: 'Waiting hold',
			status: 'up_next',
			up_next_rank: 4,
			hold_status: 'waiting',
			hold_position: 3,
			hold_expected_on: '2027-01-20'
		})
	].map(toBookRow);

	it('keeps the priority order and hides holds when library holds are off', () => {
		const out = buildUpNext(shelf, { libraryHolds: false, loanDays: 21 }, { limit: 50, offset: 0 });
		expect(out.books.map((b) => [b.id, b.rank, b.hold])).toEqual([
			['u1', 1, null],
			['h', 2, null],
			['u2', 3, null],
			['w', 4, null]
		]);
		expect(out.total).toBe(4);
		expect(out.settings).toEqual({ libraryHolds: false, loanDays: 21 });
	});

	it('pins ready holds above the numbered order when library holds are on', () => {
		const out = buildUpNext(shelf, { libraryHolds: true, loanDays: 14 }, { limit: 2, offset: 1 });
		expect(out.books.map((b) => [b.id, b.rank])).toEqual([
			['u1', 1],
			['u2', 2]
		]);
		const all = buildUpNext(shelf, { libraryHolds: true, loanDays: 14 }, { limit: 50, offset: 0 });
		expect(all.books[0]).toMatchObject({
			id: 'h',
			rank: null,
			hold: { status: 'ready', position: null, expectedOn: null }
		});
		expect(all.books[3].hold).toEqual({ status: 'waiting', position: 3, expectedOn: '2027-01-20' });
		expect(all.total).toBe(4);
	});
});

describe('history through runTool', () => {
	it('rejects bad input', async () => {
		const { db } = fakeDb({ app_settings: [APP_ON] });
		expect(await runTool('get_reading_history', db, { limit: 5000 })).toMatchObject({
			error: 'bad_input'
		});
		expect(await runTool('get_reading_history', db, { since: 'last year' })).toMatchObject({
			error: 'bad_input'
		});
		expect(await runTool('get_up_next', db, { offset: -1 })).toMatchObject({ error: 'bad_input' });
	});

	it('only asks the database for finished and abandoned books', async () => {
		const { db } = fakeDb({
			app_settings: [APP_ON],
			books: [
				bookRow({ id: 'r', status: 'reading' }),
				bookRow({ id: 'f', finished_on: '2026-02-01' })
			]
		});
		const out = (await runTool('get_reading_history', db, undefined, { today: TODAY })) as {
			books: { id: string }[];
			total: number;
		};
		expect(out.books.map((b) => b.id)).toEqual(['f']);
		expect(out.total).toBe(1);
	});
});
