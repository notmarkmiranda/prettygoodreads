/**
 * Goodreads library import (My Books → Import and export → Export Library).
 * Goodreads has had no public API since 2020; the CSV export is the supported path.
 *
 * Shelves map to statuses; star ratings become 😀 / 😐 / ☹️ (src/lib/ratings.ts).
 * Reviews and notes are deliberately ignored.
 * Goodreads has no daily progress, so imported books arrive without logs.
 */
import type { ISODate } from './progress.ts';
import { goodreadsRating, type Rating } from './ratings.ts';
import { normalizeTag, normalizeTags } from './tags.ts';

export type ImportStatus = 'finished' | 'reading' | 'up_next' | 'abandoned';

export interface GoodreadsBook {
	goodreadsId: string;
	title: string;
	author: string | null;
	pages: number | null;
	isbn: string | null;
	shelf: string;
	status: ImportStatus | null; // null = shelf we don't map; skipped
	dateRead: ISODate | null;
	dateAdded: ISODate | null;
	/** From "My Rating" (stars); null when unrated. */
	rating: Rating | null;
	/** Your own shelves on top of the three built-in ones (and the exclusive shelf). */
	shelves: string[];
}

/** Minimal RFC 4180 CSV parser (quoted fields, commas and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	const src = text.replace(/^﻿/, '');
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (quoted) {
			if (c === '"' && src[i + 1] === '"') {
				field += '"';
				i++;
			} else if (c === '"') quoted = false;
			else field += c;
		} else if (c === '"') quoted = true;
		else if (c === ',') {
			row.push(field);
			field = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && src[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += c;
	}
	if (field || row.length) rows.push([...row, field]);
	return rows.filter((r) => r.some((f) => f.trim()));
}

/** "2024/03/15" → "2024-03-15"; anything else → null. */
export function goodreadsDate(s: string | undefined): ISODate | null {
	const m = (s ?? '').trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
	if (!m) return null;
	return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

/** ISBNs are exported as ="0123456789"; keep just the digits/X. */
function cleanIsbn(s: string | undefined): string | null {
	const v = (s ?? '').replace(/[^0-9Xx]/g, '');
	return v.length >= 10 ? v.toUpperCase() : null;
}

const DNF = /(did.?not.?finish|\bdnf\b|abandon|gave.?up)/i;

export function shelfStatus(shelf: string): ImportStatus | null {
	const s = shelf.trim().toLowerCase();
	if (s === 'read') return 'finished';
	if (s === 'currently-reading') return 'reading';
	if (s === 'to-read') return 'up_next';
	if (DNF.test(s)) return 'abandoned';
	return null;
}

const BUILTIN_SHELVES = new Set(['to-read', 'currently-reading', 'read']);
const PARKED = /(paused|on.?hold|\bhold\b|backlog|later|queue|someday|maybe)/i;

/** Where books on a shelf we don't know should go by default: sorted by name, else skipped. */
export function guessShelfStatus(shelf: string): ImportStatus | 'skip' {
	return shelfStatus(shelf) ?? (PARKED.test(shelf) ? 'up_next' : 'skip');
}

/** Other "exclusive" shelves in the file (e.g. started-but-paused), with their book counts. */
export function unmappedShelves(
	books: GoodreadsBook[]
): { shelf: string; count: number; guess: ImportStatus | 'skip' }[] {
	const m = new Map<string, number>();
	for (const b of books) if (!b.status) m.set(b.shelf, (m.get(b.shelf) ?? 0) + 1);
	return [...m]
		.map(([shelf, count]) => ({ shelf, count, guess: guessShelfStatus(shelf) }))
		.sort((a, b) => b.count - a.count || a.shelf.localeCompare(b.shelf));
}

/** Give books on unknown shelves the status chosen for that shelf ('skip' leaves them out). */
export function applyShelfMap(
	books: GoodreadsBook[],
	map: Record<string, ImportStatus | 'skip'>
): GoodreadsBook[] {
	return books.map((b) => {
		if (b.status) return b;
		const to = map[b.shelf];
		return to && to !== 'skip' ? { ...b, status: to } : b;
	});
}

const SMALL_WORDS = /^[^aeiouy]{2}$/i; // "rj", "tw": initials rather than a word

/**
 * A person's name from a shelf kept for recommendations: rec-nate → Nate,
 * rec-from-alex-albright → Alex Albright, rec-michael-c → Michael C.
 * Null when the shelf isn't of that kind.
 */
export function recommenderFromShelf(shelf: string): string | null {
	const m = shelf.trim().match(/^rec(?:ommended)?[-_](?:by[-_]|from[-_])?(.+)$/i);
	if (!m) return null;
	const words = m[1].split(/[-_\s]+/).filter(Boolean);
	if (!words.length) return null;
	return words
		.map((w) =>
			w.length === 1 || SMALL_WORDS.test(w)
				? w.toUpperCase()
				: w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
		)
		.join(' ');
}

/** A shelf name as a tag: founding-fathers → "founding fathers". */
export function shelfTag(shelf: string): string {
	return normalizeTag(shelf.replace(/[-_]+/g, ' '));
}

export interface ShelfSummary {
	/** Shelves read as a recommender's name, with that name filled in (editable). */
	recs: { shelf: string; name: string; count: number }[];
	/** Every other shelf of yours. */
	tags: { shelf: string; tag: string; count: number }[];
}

/** Your own shelves in the file, split into recommender shelves and topic shelves. */
export function shelfSummary(books: GoodreadsBook[]): ShelfSummary {
	const counts = new Map<string, number>();
	for (const b of books) for (const sh of b.shelves) counts.set(sh, (counts.get(sh) ?? 0) + 1);
	const out: ShelfSummary = { recs: [], tags: [] };
	for (const [shelf, count] of counts) {
		const name = recommenderFromShelf(shelf);
		if (name) out.recs.push({ shelf, name, count });
		else if (shelfTag(shelf)) out.tags.push({ shelf, tag: shelfTag(shelf), count });
	}
	out.recs.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	out.tags.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
	return out;
}

/** What to carry over from shelves: which topic shelves become tags, and recommender names. */
export interface ShelfChoices {
	tagShelves: Set<string>;
	/** shelf → name to show under "Recommended by" (shelves not here are ignored). */
	recNames: Map<string, string>;
}

/** Tags and "Recommended by" for one book, from the shelves it's on. */
export function bookExtras(
	b: Pick<GoodreadsBook, 'shelves'>,
	choices: ShelfChoices
): { tags: string[]; referred_by: string | null } {
	const tags = normalizeTags(b.shelves.filter((s) => choices.tagShelves.has(s)).map(shelfTag));
	// The field holds one name; a book on several recommender shelves gets the first.
	const rec = b.shelves.map((s) => choices.recNames.get(s)?.trim()).find(Boolean);
	return { tags, referred_by: rec ? rec.slice(0, 200) : null };
}

/**
 * Books already imported (by Goodreads ID) that this export can add tags or a
 * recommender to. Tags are only added, and a recommender only fills an empty field.
 */
export function metaBackfill(
	books: GoodreadsBook[],
	existing: {
		id: string;
		external_id: string | null;
		tags: string[];
		referred_by: string | null;
	}[],
	choices: ShelfChoices
): { id: string; tags?: string[]; referred_by?: string }[] {
	const byId = new Map(existing.filter((b) => b.external_id).map((b) => [b.external_id!, b]));
	const out: { id: string; tags?: string[]; referred_by?: string }[] = [];
	for (const b of books) {
		const have = b.goodreadsId ? byId.get(goodreadsExternalId(b.goodreadsId)) : undefined;
		if (!have) continue;
		const extra = bookExtras(b, choices);
		const row: { id: string; tags?: string[]; referred_by?: string } = { id: have.id };
		const merged = normalizeTags([...have.tags, ...extra.tags]);
		if (merged.length > have.tags.length) row.tags = merged;
		if (!have.referred_by && extra.referred_by) row.referred_by = extra.referred_by;
		if (row.tags || row.referred_by) out.push(row);
	}
	return out;
}

export class GoodreadsFormatError extends Error {}

/** Parse a Goodreads export. Throws GoodreadsFormatError if it isn't one. */
export function parseGoodreads(text: string): GoodreadsBook[] {
	const [header, ...rows] = parseCsv(text);
	if (!header) throw new GoodreadsFormatError('The file is empty.');
	const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
	const idx = {
		id: col('book id'),
		title: col('title'),
		author: col('author'),
		pages: col('number of pages'),
		isbn13: col('isbn13'),
		isbn: col('isbn'),
		shelf: col('exclusive shelf'),
		shelves: col('bookshelves'),
		read: col('date read'),
		added: col('date added'),
		rating: col('my rating')
	};
	if (idx.title < 0 || idx.shelf < 0) {
		throw new GoodreadsFormatError(
			"This doesn't look like a Goodreads export (no Title or Exclusive Shelf column)."
		);
	}
	return rows
		.map((r) => {
			const pages = parseInt(r[idx.pages] ?? '', 10);
			const shelf = (r[idx.shelf] ?? '').trim();
			return {
				goodreadsId: (r[idx.id] ?? '').trim(),
				title: (r[idx.title] ?? '').trim(),
				author: (r[idx.author] ?? '').trim() || null,
				pages: Number.isFinite(pages) && pages > 0 ? pages : null,
				isbn: cleanIsbn(r[idx.isbn13]) ?? cleanIsbn(r[idx.isbn]),
				shelf,
				status: shelfStatus(shelf),
				dateRead: goodreadsDate(r[idx.read]),
				dateAdded: goodreadsDate(r[idx.added]),
				rating: idx.rating < 0 ? null : goodreadsRating(r[idx.rating]),
				shelves:
					idx.shelves < 0
						? []
						: [
								...new Set(
									(r[idx.shelves] ?? '')
										.split(',')
										.map((x) => x.trim())
										.filter((x) => x && x !== shelf && !BUILTIN_SHELVES.has(x))
								)
							]
			};
		})
		.filter((b) => b.title);
}

const norm = (s: string | null) =>
	(s ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

/** Title key, ignoring case, punctuation and a trailing "(Series, #2)". */
export function titleKey(title: string): string {
	return norm(title.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, ''));
}

/** Title + author key for spotting books you already have. */
export function bookKey(title: string, author: string | null): string {
	return `${titleKey(title)}|${norm(author)}`;
}

/**
 * Same book if the titles match and the authors match, or either side has no
 * author (books imported from the old sheet have none).
 */
function makeMatcher(books: { title: string; author: string | null }[]) {
	const byTitle = new Map<string, Set<string>>();
	return {
		add(b: { title: string; author: string | null }) {
			const t = titleKey(b.title);
			if (!byTitle.has(t)) byTitle.set(t, new Set());
			byTitle.get(t)!.add(norm(b.author));
		},
		has(b: { title: string; author: string | null }) {
			const authors = byTitle.get(titleKey(b.title));
			if (!authors) return false;
			const a = norm(b.author);
			return a === '' || authors.has('') || authors.has(a);
		},
		init() {
			for (const b of books) this.add(b);
			return this;
		}
	}.init();
}

export interface ExistingBook {
	title: string;
	author: string | null;
	external_id: string | null;
}

export const goodreadsExternalId = (id: string) => `goodreads:${id}`;

export interface ImportPlan {
	toImport: GoodreadsBook[];
	duplicates: GoodreadsBook[];
	unmapped: GoodreadsBook[];
	counts: Record<ImportStatus, number>;
}

/** Decide what to import: skip unmapped shelves and books already in the app. */
export function planImport(
	books: GoodreadsBook[],
	existing: ExistingBook[],
	include: Record<ImportStatus, boolean>
): ImportPlan {
	const haveIds = new Set(existing.map((b) => b.external_id).filter(Boolean));
	const have = makeMatcher(existing);
	const inFile = makeMatcher([]);
	const plan: ImportPlan = {
		toImport: [],
		duplicates: [],
		unmapped: [],
		counts: { finished: 0, reading: 0, up_next: 0, abandoned: 0 }
	};
	for (const b of books) {
		if (!b.status) {
			plan.unmapped.push(b);
			continue;
		}
		const dup =
			(b.goodreadsId && haveIds.has(goodreadsExternalId(b.goodreadsId))) ||
			have.has(b) ||
			inFile.has(b);
		if (dup) {
			plan.duplicates.push(b);
			continue;
		}
		inFile.add(b);
		if (!include[b.status]) continue;
		plan.toImport.push(b);
		plan.counts[b.status]++;
	}
	// Up next keeps the order you added them on Goodreads (oldest first), after the rest.
	const upNext = plan.toImport
		.filter((b) => b.status === 'up_next')
		.sort((a, b) => (a.dateAdded ?? '').localeCompare(b.dateAdded ?? ''));
	plan.toImport = [...plan.toImport.filter((b) => b.status !== 'up_next'), ...upNext];
	return plan;
}

/** Book row for the database. No goals, no logs; dates best-effort from Goodreads. */
export function toBookRow(
	b: GoodreadsBook,
	today: ISODate,
	extras?: { tags: string[]; referred_by: string | null }
) {
	const status = b.status!;
	const started =
		status === 'reading'
			? (b.dateAdded ?? today)
			: status === 'finished'
				? (b.dateRead ?? b.dateAdded ?? today)
				: (b.dateAdded ?? today);
	return {
		title: b.title,
		author: b.author,
		total_pages: b.pages,
		external_id: b.goodreadsId ? goodreadsExternalId(b.goodreadsId) : null,
		isbn: b.isbn,
		cover_url: null,
		status,
		start_percent: 0,
		started_on: started,
		finished_on: status === 'finished' ? (b.dateRead ?? b.dateAdded) : null,
		// No Date Read: the finish date is the date added, a guess. Year in Pages,
		// pace and the agent's backtest leave these out.
		finished_on_estimated: status === 'finished' && !b.dateRead,
		goal_type: null,
		goal_date: null,
		goal_pace: null,
		due_date: null,
		// Only a read you finished or gave up on carries a rating.
		rating: status === 'finished' || status === 'abandoned' ? b.rating : null,
		...(extras ? { tags: extras.tags, referred_by: extras.referred_by } : {})
	};
}

/**
 * Books already imported (by Goodreads ID), finished or abandoned and not yet
 * rated in the app, that the export has a rating for. A re-import fills these
 * in; it never changes a rating you set in the app.
 */
export function ratingBackfill(
	books: GoodreadsBook[],
	existing: {
		id: string;
		external_id: string | null;
		status: string;
		rating?: Rating | null;
	}[]
): { id: string; rating: Rating }[] {
	const byGoodreadsId = new Map(
		existing
			.filter(
				(b) => b.external_id && !b.rating && (b.status === 'finished' || b.status === 'abandoned')
			)
			.map((b) => [b.external_id!, b.id])
	);
	const out: { id: string; rating: Rating }[] = [];
	for (const b of books) {
		if (!b.rating || !b.goodreadsId) continue;
		const id = byGoodreadsId.get(goodreadsExternalId(b.goodreadsId));
		if (id) out.push({ id, rating: b.rating });
	}
	return out;
}

/**
 * Books already imported (matched by Goodreads ID) that are missing an ISBN the
 * export has, so a re-import can fill them in without creating duplicates.
 */
export function isbnBackfill(
	books: GoodreadsBook[],
	existing: { id: string; external_id: string | null; isbn: string | null }[]
): { id: string; isbn: string }[] {
	const byGoodreadsId = new Map(
		existing.filter((b) => b.external_id && !b.isbn).map((b) => [b.external_id!, b.id])
	);
	const out: { id: string; isbn: string }[] = [];
	for (const b of books) {
		if (!b.isbn || !b.goodreadsId) continue;
		const id = byGoodreadsId.get(goodreadsExternalId(b.goodreadsId));
		if (id) out.push({ id, isbn: b.isbn });
	}
	return out;
}

/**
 * Why a re-import has no ISBNs to add, for a clear message: how many books from
 * the file are already in the app (by Goodreads ID) without an ISBN, and how
 * many of those the file itself has no ISBN for.
 */
export function isbnBackfillGap(
	books: GoodreadsBook[],
	existing: { external_id: string | null; isbn: string | null }[]
): { missingInApp: number; missingInFile: number } {
	const needIsbn = new Set(
		existing.filter((b) => b.external_id && !b.isbn).map((b) => b.external_id)
	);
	let missingInApp = 0;
	let missingInFile = 0;
	for (const b of books) {
		if (!b.goodreadsId || !needIsbn.has(goodreadsExternalId(b.goodreadsId))) continue;
		missingInApp++;
		if (!b.isbn) missingInFile++;
	}
	return { missingInApp, missingInFile };
}
