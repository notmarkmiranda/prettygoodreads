/** Book search via Open Library (no API key). Spec section 5. */

export interface BookResult {
	externalId: string;
	title: string;
	author: string | null;
	coverUrl: string | null;
	pages: number | null;
}

interface Doc {
	key: string;
	title: string;
	author_name?: string[];
	cover_i?: number;
	number_of_pages_median?: number;
}

export function coverUrl(coverId: number, size: 'S' | 'M' | 'L' = 'M'): string {
	return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;
}

export async function searchBooks(query: string, signal?: AbortSignal): Promise<BookResult[]> {
	const q = query.trim();
	if (q.length < 2) return [];
	const url = new URL('https://openlibrary.org/search.json');
	url.searchParams.set('q', q);
	url.searchParams.set('fields', 'key,title,author_name,cover_i,number_of_pages_median,isbn');
	url.searchParams.set('limit', '10');

	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
	const body = (await res.json()) as { docs: Doc[] };
	return body.docs.map((d) => ({
		externalId: d.key,
		title: d.title,
		author: d.author_name?.[0] ?? null,
		coverUrl: d.cover_i ? coverUrl(d.cover_i) : null,
		pages: d.number_of_pages_median ?? null
	}));
}
