/**
 * Template copy for "Your Year in Pages" cards. Pure: YearFacts in, the cards
 * to show out, in CARD_IDS order. A card with nothing to say is left out,
 * never shown with zeros. The AI's copy (a later step) replaces `line` only;
 * this copy is what shows when AI is off or a line fails the fact check.
 */
import type { ISODate } from './progress.ts';
import { CARD_IDS, type CardId, type FactBook, type YearFacts } from './contracts/yearFacts.ts';
import { READER_TYPES } from './yearInPages.ts';

export interface CardCopy {
	id: CardId;
	/** Small label above the big text. */
	eyebrow: string;
	/** The one big thing on the card: a number, a month, a title. */
	big: string;
	/** The sentence. */
	line: string;
	/** Optional second, quieter sentence. */
	detail?: string;
	/** The book the card is about (favorite, didn't land). */
	book?: FactBook;
	/** Covers for the cover wall, most recent first. */
	books?: FactBook[];
}

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

export const num = (n: number) => n.toLocaleString('en-US');
const count = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;
/** "Oct 12" from a local date, without any time-zone conversion. */
export const shortDate = (d: ISODate) =>
	`${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${+d.slice(8, 10)}`;
const by = (b: FactBook) => (b.author ? `${b.title} by ${b.author}` : b.title);

/** What each reader type means, in a line. */
export const READER_TYPE_LINES: Record<(typeof READER_TYPES)[number]['id'], string> = {
	devourer: 'Fifty books or more. Shelves fear you.',
	'series-binger': 'When you find an author you love, you stay a while.',
	rereader: 'You know a good book is worth reading twice.',
	marathoner: 'A month or more of reading every single day.',
	sprinter: 'Most of your books took a week or less, start to finish.',
	'tome-tamer': 'Big books don\u2019t scare you. Your average read was a doorstop.',
	'burst-reader': 'You read in bursts: half your year came in one big month.',
	explorer: 'Almost every book was a new author. Always looking for the next voice.',
	steady: 'A book finished in most months of the year. Slow and steady, all year long.',
	'fresh-start': 'Every reading life starts somewhere. This is a good start.',
	'page-turner': 'Book after book, one page at a time.'
};

function card(f: YearFacts, id: CardId): CardCopy | null {
	const year = f.year;
	switch (id) {
		case 'intro':
			if (f.booksFinished === 0 && f.daysLogged === 0) return null;
			return {
				id,
				eyebrow: 'Your Year in Pages',
				big: String(year),
				line: f.displayName
					? `${f.displayName}, here\u2019s your ${year} in pages.`
					: `Here\u2019s your ${year} in pages.`,
				detail: 'Tap to go through it.'
			};
		case 'bigNumber':
			if (f.booksFinished > 0)
				return {
					id,
					eyebrow: `Finished in ${year}`,
					big: count(f.booksFinished, 'book'),
					line:
						f.finishedPages > 0
							? `${count(f.booksFinished, 'book')} and ${count(f.finishedPages, 'page')}.`
							: `You finished ${count(f.booksFinished, 'book')}.`,
					detail:
						f.loggedPages > 0 ? `${count(f.loggedPages, 'page')} logged in Good Pages.` : undefined
				};
			if (f.loggedPages > 0)
				return {
					id,
					eyebrow: `Read in ${year}`,
					big: count(f.loggedPages, 'page'),
					line: `${count(f.loggedPages, 'page')} logged in Good Pages.`
				};
			return null;
		case 'busiestMonth': {
			const m = f.busiestMonth;
			// One finish all year makes no "busiest" month.
			if (!m || f.booksFinished < 2) return null;
			const name = MONTHS[m.month - 1];
			const pages = m.loggedPages || m.finishedPages;
			return {
				id,
				eyebrow: 'Busiest month',
				big: name,
				line: pages
					? `${name} was your month: ${count(pages, 'page')}.`
					: `${name} was your month.`,
				detail: `${count(m.booksFinished, 'book')} finished.`
			};
		}
		case 'streak': {
			const s = f.longestStreak;
			if (!s || s.days < 2) return null;
			return {
				id,
				eyebrow: 'Longest streak',
				big: count(s.days, 'day'),
				line: `${num(s.days)} days in a row with a log, ${shortDate(s.from)} to ${shortDate(s.to)}.`,
				detail: f.busiestDay
					? `Your best day: ${count(f.busiestDay.pages, 'page')} on ${shortDate(f.busiestDay.date)}.`
					: undefined
			};
		}
		case 'favorite': {
			const b = f.favorite;
			if (!b) return null;
			return {
				id,
				eyebrow: 'A favorite',
				big: b.title,
				line:
					b.daysTaken !== null
						? `You loved ${by(b)}, and read it in ${count(b.daysTaken, 'day')}.`
						: `You loved ${by(b)}.`,
				book: b
			};
		}
		case 'topAuthorOrTag':
			if (f.topAuthor)
				return {
					id,
					eyebrow: 'Most-read author',
					big: f.topAuthor.name,
					line: `You read ${count(f.topAuthor.books, 'book')} by ${f.topAuthor.name}.`
				};
			// A tag on a single book isn't a pattern.
			if (f.topTag && f.topTag.books >= 2)
				return {
					id,
					eyebrow: 'Most-read tag',
					big: f.topTag.tag,
					line: `${count(f.topTag.books, 'book')} tagged ${f.topTag.tag}.`
				};
			return null;
		case 'didNotLand': {
			const b = f.didNotLand;
			if (!b) return null;
			return {
				id,
				eyebrow: 'Not every book is for you',
				big: b.title,
				line: `${b.title} didn\u2019t land, and that\u2019s fine.`,
				detail: 'You gave it a go, and made room for the next one.',
				book: b
			};
		}
		case 'readerType': {
			if (f.booksFinished === 0) return null;
			const line =
				READER_TYPE_LINES[f.readerType.id as keyof typeof READER_TYPE_LINES] ??
				'A reading year all your own.';
			return { id, eyebrow: 'Your reader type', big: f.readerType.name, line };
		}
		case 'coverWall':
			if (f.books.length === 0) return null;
			return {
				id,
				eyebrow: 'Your shelf',
				big: count(f.books.length, 'book'),
				line: `Every book you finished in ${year}.`,
				books: f.books
			};
	}
}

/** The cards to show, in order, with nothing empty. */
export function yearCards(f: YearFacts, order: readonly CardId[] = CARD_IDS): CardCopy[] {
	return order.map((id) => card(f, id)).filter((c): c is CardCopy => c !== null);
}
