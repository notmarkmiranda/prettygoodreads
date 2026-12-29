import type { ISODate } from '../progress.ts';
import type { AppSettings, ReaderDb } from './db.ts';

/** What every tool gets: the reader's own client, today's date and the admin settings. */
export interface ToolContext {
	db: ReaderDb;
	/** The server's local date (UTC on Vercel). */
	today: ISODate;
	app: AppSettings;
	/** Open Library and Google Books calls (search_candidates, get_book, get_library_book). */
	signal?: AbortSignal;
}
