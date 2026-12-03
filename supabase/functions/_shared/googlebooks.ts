// GENERATED from src/lib/googlebooks.ts by scripts/sync-functions-shared.mjs. Do not edit.
/**
 * Google Books search, the backup source: it picks up new releases within days,
 * while Open Library's search index can lag by months. Needs an API key (Google
 * refuses keyless requests); the key is public and restricted to the app's site.
 */
import type { BookResult } from './openlibrary.ts';
import { parseIsbn } from './isbn.ts';

interface Volume {
	id: string;
	volumeInfo: {
		title?: string;
		subtitle?: string;
		authors?: string[];
		pageCount?: number;
		imageLinks?: { thumbnail?: string; smallThumbnail?: string };
		categories?: string[];
		industryIdentifiers?: { type: string; identifier: string }[];
	};
}

/** Google's cover URL over https, without the page-curl effect. */
export function googleCover(url: string | undefined): string | null {
	if (!url) return null;
	return url.replace(/^http:/, 'https:').replace(/&edge=curl/, '');
}

export function fromVolume(v: Volume): BookResult | null {
	const i = v.volumeInfo;
	if (!i.title) return null;
	const ids = i.industryIdentifiers ?? [];
	const raw =
		ids.find((x) => x.type === 'ISBN_13')?.identifier ??
		ids.find((x) => x.type === 'ISBN_10')?.identifier;
	return {
		externalId: `google:${v.id}`,
		title: i.title,
		author: i.authors?.[0] ?? null,
		coverUrl: googleCover(i.imageLinks?.thumbnail ?? i.imageLinks?.smallThumbnail),
		pages: i.pageCount || null,
		authors: i.authors ?? [],
		categories: i.categories ?? [],
		isbn: raw ? parseIsbn(raw) : null
	};
}

/**
 * A Google Books query for one edition, or a title + author as quoted phrases
 * (`intitle:` alone covers only the next word). The subtitle and a series
 * suffix are dropped: Goodreads titles carry them, Google's often don't.
 */
export function googleQuery(
	q: { isbn: string } | { title: string; author: string | null }
): string {
	if ('isbn' in q) return `isbn:${q.isbn}`;
	const clean = (s: string) => s.replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
	const title = clean(q.title.replace(/\s*\([^)]*#\s*\d+[^)]*\)\s*$/, '').split(/[:–—]/)[0]);
	return q.author ? `intitle:"${title}" inauthor:"${clean(q.author)}"` : `intitle:"${title}"`;
}

export async function searchGoogle(
	query: string,
	key: string,
	opts: { limit?: number; signal?: AbortSignal; referer?: string } = {}
): Promise<BookResult[]> {
	const url = new URL('https://www.googleapis.com/books/v1/volumes');
	url.searchParams.set('q', query);
	url.searchParams.set('maxResults', String(opts.limit ?? 8));
	url.searchParams.set('printType', 'books');
	url.searchParams.set('key', key);
	// Server-side callers send the app's site as the Referer, so the same
	// website-restricted key works there (browsers send it themselves).
	const headers: Record<string, string> = opts.referer ? { Referer: opts.referer } : {};
	const res = await fetch(url, { signal: opts.signal, headers });
	if (!res.ok) throw new Error(`Google Books search failed (${res.status})`);
	const body = (await res.json()) as { items?: Volume[] };
	return (body.items ?? []).map(fromVolume).filter((r): r is BookResult => r !== null);
}
