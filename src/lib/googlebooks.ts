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
		isbn: raw ? parseIsbn(raw) : null
	};
}

export async function searchGoogle(
	query: string,
	key: string,
	opts: { limit?: number; signal?: AbortSignal } = {}
): Promise<BookResult[]> {
	const url = new URL('https://www.googleapis.com/books/v1/volumes');
	url.searchParams.set('q', query);
	url.searchParams.set('maxResults', String(opts.limit ?? 8));
	url.searchParams.set('printType', 'books');
	url.searchParams.set('key', key);
	const res = await fetch(url, { signal: opts.signal });
	if (!res.ok) throw new Error(`Google Books search failed (${res.status})`);
	const body = (await res.json()) as { items?: Volume[] };
	return (body.items ?? []).map(fromVolume).filter((r): r is BookResult => r !== null);
}
