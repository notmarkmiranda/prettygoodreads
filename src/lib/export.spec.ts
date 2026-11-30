import { describe, expect, it } from 'vitest';
import { csvCell, toCsv, type ExportBook } from './export';

const book = (over: Partial<ExportBook>): ExportBook => ({
	id: 'b1',
	title: 'Spin Selling',
	author: 'Neil Rackham',
	total_pages: 197,
	status: 'finished',
	start_percent: 0,
	started_on: '2026-11-12',
	finished_on: '2026-11-24',
	goal_type: 'pace',
	goal_date: null,
	goal_pace: 5.58,
	due_date: null,
	external_id: null,
	cover_url: null,
	...over
});

describe('csvCell', () => {
	it('quotes commas, quotes and newlines', () => {
		expect(csvCell('Dungeon Crawler Carl, Book 2')).toBe('"Dungeon Crawler Carl, Book 2"');
		expect(csvCell('The "Best" Book')).toBe('"The ""Best"" Book"');
		expect(csvCell('a\nb')).toBe('"a\nb"');
	});

	it('leaves numbers and plain text alone, empties nulls', () => {
		expect(csvCell(42.5)).toBe('42.5');
		expect(csvCell('Piranesi')).toBe('Piranesi');
		expect(csvCell(null)).toBe('');
	});

	it('neutralises spreadsheet formulas', () => {
		expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
	});
});

describe('toCsv', () => {
	it('writes one row per log, oldest book and log first', () => {
		const csv = toCsv(
			[book({}), book({ id: 'b0', title: 'Older', started_on: '2026-09-01', status: 'reading' })],
			[
				{ book_id: 'b1', logged_on: '2026-11-13', percent: 22 },
				{ book_id: 'b1', logged_on: '2026-11-12', percent: 14 },
				{ book_id: 'b0', logged_on: '2026-09-01', percent: 10 }
			]
		);
		const rows = csv.trim().split('\r\n');
		expect(rows[0].startsWith('book_title,author,total_pages')).toBe(true);
		expect(rows).toHaveLength(4);
		expect(rows[1]).toMatch(/^Older,/);
		expect(rows[2]).toMatch(/2026-11-12,14$/);
		expect(rows[3]).toMatch(/2026-11-13,22$/);
	});

	it('keeps books that have no logs', () => {
		const rows = toCsv([book({ title: 'Not started' })], [])
			.trim()
			.split('\r\n');
		expect(rows).toHaveLength(2);
		expect(rows[1]).toMatch(/^Not started,.*,,$/);
	});
});

describe('toCsv tags and recommended by', () => {
	it('adds tags (semicolon-separated) and recommended by as columns', () => {
		const csv = toCsv([book({ tags: ['sci-fi', 'book club'], referred_by: 'Tyler' })], []);
		const [header, row] = csv.trim().split('\r\n');
		const cols = header.split(',');
		const cells = row.split(',');
		expect(cells[cols.indexOf('tags')]).toBe('sci-fi; book club');
		expect(cells[cols.indexOf('referred_by')]).toBe('Tyler');
	});
});
