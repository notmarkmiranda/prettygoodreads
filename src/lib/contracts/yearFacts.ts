/**
 * Contract C1: the facts a "Your Year in Pages" recap may mention.
 *
 * Code computes every value here (buildYearFacts in src/lib/yearInPages.ts).
 * The AI only writes words about them, and a fact check rejects any number or
 * title in its copy that isn't in these facts. Frozen once approved: a change
 * needs Mark's OK and a matching change in the agent repo.
 */
import type { ISODate } from '../progress.ts';
import type { Rating } from '../ratings.ts';

export const YEAR_FACTS_VERSION = 1;

/** The cards, in their default order. A card with no data is skipped. */
export const CARD_IDS = [
	'intro',
	'bigNumber',
	'busiestMonth',
	'streak',
	'favorite',
	'topAuthorOrTag',
	'didNotLand',
	'readerType',
	'coverWall'
] as const;
export type CardId = (typeof CARD_IDS)[number];

/** A finished book as a recap may name it. */
export interface FactBook {
	/** reading.books id. */
	id: string;
	title: string;
	author: string | null;
	pages: number | null;
	coverUrl: string | null;
	finishedOn: ISODate;
	rating: Rating | null;
	/** Days from start to finish; null when the start date isn't real (Goodreads imports). */
	daysTaken: number | null;
	/** True when this copy is a reread. */
	reread: boolean;
}

export interface MonthFacts {
	/** 1 to 12. */
	month: number;
	booksFinished: number;
	/** Pages of books finished that month (known page counts only). */
	finishedPages: number;
	/** Pages logged in the app that month. */
	loggedPages: number;
}

export interface YearFacts {
	version: typeof YEAR_FACTS_VERSION;
	year: number;
	/** Last date counted. A recap is built once, after this date, and then frozen. */
	cutoff: ISODate;
	/** settings.display_name, for the intro card. */
	displayName: string | null;

	/** The big number: books finished in the year (each reread copy counts). */
	booksFinished: number;
	/** Sum of total_pages for those books. */
	finishedPages: number;
	/** Finished books with no page count, left out of finishedPages. */
	booksWithoutPages: number;
	/** Finished books left out because their finish date is an estimate. */
	estimatedLeftOut: number;
	/** Pages logged in the app (reading.daily_progress) in the year. */
	loggedPages: number;
	/** Distinct days with a log. 0 means the log-based cards are skipped. */
	daysLogged: number;

	/** Always 12 entries, January first. */
	months: MonthFacts[];
	/** Month with the most books finished, ties broken by more logged pages. Null with no finishes. */
	busiestMonth: MonthFacts | null;
	/** Longest run of consecutive days with a log. Null without logs. */
	longestStreak: { days: number; from: ISODate; to: ISODate } | null;
	/** Day with the most logged pages. Null without logs. */
	busiestDay: { date: ISODate; pages: number } | null;

	/** A 😀 book: the one finished fastest, else the most recent. Null without one. */
	favorite: FactBook | null;
	/** Most-finished author, only with 2 or more books. */
	topAuthor: { name: string; books: number } | null;
	/** Most-used tag on finished books; the card uses it when topAuthor is null. */
	topTag: { tag: string; books: number } | null;
	/** A ☹️ book, said kindly. Null without one. */
	didNotLand: FactBook | null;
	/** Chosen by rules from a fixed list (step 1). The AI may only describe it. */
	readerType: { id: string; name: string };

	/** Every book finished in the year, most recent first, for the cover wall. */
	books: FactBook[];
}
