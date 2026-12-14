/**
 * CSV backup of all books and logs: one row per log, with the book's details
 * repeated on each row. Books without any logs still get one row (empty log
 * columns), so nothing is lost. Opens in Numbers, Excel or Google Sheets.
 */

export interface ExportBook {
	id: string;
	title: string;
	author: string | null;
	total_pages: number | null;
	status: string;
	start_percent: number;
	started_on: string;
	finished_on: string | null;
	goal_type: string | null;
	goal_date: string | null;
	goal_pace: number | null;
	due_date: string | null;
	external_id: string | null;
	cover_url: string | null;
	track_by?: string;
	tags?: string[];
	referred_by?: string | null;
	rating?: string | null;
}

export interface ExportLog {
	book_id: string;
	logged_on: string;
	percent: number;
}

const COLUMNS = [
	'book_title',
	'author',
	'total_pages',
	'status',
	'start_percent',
	'started_on',
	'finished_on',
	'goal_type',
	'goal_date',
	'goal_pace',
	'due_date',
	'external_id',
	'cover_url',
	'track_by',
	'tags',
	'referred_by',
	'rating',
	'logged_on',
	'percent'
] as const;

/** RFC 4180 quoting; also neutralises spreadsheet formulas in text cells. */
export function csvCell(v: unknown): string {
	if (v === null || v === undefined) return '';
	let s = String(v);
	if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
	return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(books: ExportBook[], logs: ExportLog[]): string {
	const byBook = new Map<string, ExportLog[]>();
	for (const l of logs) {
		const list = byBook.get(l.book_id) ?? [];
		list.push(l);
		byBook.set(l.book_id, list);
	}

	const lines = [COLUMNS.join(',')];
	const sorted = [...books].sort((a, b) => a.started_on.localeCompare(b.started_on));
	for (const b of sorted) {
		const bookCells = [
			b.title,
			b.author,
			b.total_pages,
			b.status,
			b.start_percent,
			b.started_on,
			b.finished_on,
			b.goal_type,
			b.goal_date,
			b.goal_pace,
			b.due_date,
			b.external_id,
			b.cover_url,
			b.track_by ?? 'percent',
			// Semicolon-separated so the cell stays one column.
			(b.tags ?? []).join('; '),
			b.referred_by ?? null,
			b.rating ?? null
		];
		const bookLogs = (byBook.get(b.id) ?? []).sort((x, y) =>
			x.logged_on.localeCompare(y.logged_on)
		);
		if (bookLogs.length === 0) lines.push([...bookCells, null, null].map(csvCell).join(','));
		for (const l of bookLogs)
			lines.push([...bookCells, l.logged_on, l.percent].map(csvCell).join(','));
	}
	return lines.join('\r\n') + '\r\n';
}

/** Trigger a download (on iPhone this opens the share sheet). */
export function downloadCsv(filename: string, csv: string) {
	// BOM so Excel reads UTF-8 titles correctly.
	const blob = new Blob([String.fromCharCode(0xfeff), csv], { type: 'text/csv;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
