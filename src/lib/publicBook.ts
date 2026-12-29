/**
 * Public, shareable book pages:
 *   /b/ol-OL45804W     an Open Library work
 *   /b/g-zyTCAlFPjgYC  a Google Books volume
 * (Old /b/OL45804W links redirect to /b/ol-OL45804W.)
 *
 * Plain functions only (no Svelte, no Supabase): the /b Vercel function
 * (api/b.ts) uses them to turn Open Library / Google Books JSON into a full
 * HTML page with Open Graph tags, and the app uses bookShareUrl() to make the
 * link. Nothing is stored; the CDN cache is the only copy.
 */
import { authorsMatch, titlesMatch } from './matching.ts';

// ---------------------------------------------------------------------------
// Book references and links
// ---------------------------------------------------------------------------

/** An Open Library work ID, like OL45804W. */
export const WORK_ID = /^OL\d+W$/;
/** A Google Books volume ID, like zyTCAlFPjgYC. */
export const GOOGLE_ID = /^[A-Za-z0-9_-]{12}$/;

export const isWorkId = (id: unknown): id is string => typeof id === 'string' && WORK_ID.test(id);

export type BookSource = 'ol' | 'google';
export interface BookRef {
	source: BookSource;
	id: string;
}

const validRef = (ref: BookRef) =>
	ref.source === 'ol' ? WORK_ID.test(ref.id) : ref.source === 'google' && GOOGLE_ID.test(ref.id);

/** "/works/OL45804W" (a search result's key) → "OL45804W"; anything else → null. */
export function workIdFromKey(key: string | null | undefined): string | null {
	const id = (key ?? '').replace(/^\/works\//, '');
	return isWorkId(id) ? id : null;
}

/**
 * The ref to share for a search result: its Google Books volume when it has one
 * (Google first), else its Open Library work.
 */
export function shareRefFor(result: { externalId: string; googleId?: string }): BookRef | null {
	if (result.googleId && GOOGLE_ID.test(result.googleId)) {
		return { source: 'google', id: result.googleId };
	}
	return refFromExternalId(result.externalId);
}

/** A search result's externalId ("/works/OL…W" or "google:…") → its ref, or null. */
export function refFromExternalId(externalId: string | null | undefined): BookRef | null {
	const work = workIdFromKey(externalId);
	if (work) return { source: 'ol', id: work };
	const g = (externalId ?? '').match(/^google:(.+)$/)?.[1];
	return g && GOOGLE_ID.test(g) ? { source: 'google', id: g } : null;
}

/** The path segment after /b/: "ol-OL45804W" or "g-zyTCAlFPjgYC". */
export const bookSlug = (ref: BookRef) => `${ref.source === 'ol' ? 'ol' : 'g'}-${ref.id}`;

/**
 * /b/<slug> → the book it names. `legacy` marks an old bare work ID
 * (/b/OL45804W), which the page redirects to /b/ol-OL45804W. Null for anything
 * else: no fetch is made for an invalid ID.
 */
export function parseBookSlug(slug: unknown): { ref: BookRef; legacy: boolean } | null {
	if (typeof slug !== 'string') return null;
	if (WORK_ID.test(slug)) return { ref: { source: 'ol', id: slug }, legacy: true };
	const dash = slug.indexOf('-'); // Google IDs may contain '-': split on the first one only
	if (dash < 0) return null;
	const prefix = slug.slice(0, dash);
	const id = slug.slice(dash + 1);
	if (prefix === 'ol' && WORK_ID.test(id)) return { ref: { source: 'ol', id }, legacy: false };
	if (prefix === 'g' && GOOGLE_ID.test(id)) return { ref: { source: 'google', id }, legacy: false };
	return null;
}

/**
 * The public link for a book: `${origin}/b/ol-OL45804W` or `${origin}/b/g-…`.
 * The one place that knows the link's shape, shared by the Share button and
 * later features (e.g. an agent sharing its picks). Null for an invalid ref.
 */
export function bookShareUrl(ref: BookRef, origin: string): string | null {
	if (!validRef(ref)) return null;
	return `${origin.replace(/\/+$/, '')}/b/${bookSlug(ref)}`;
}

// ---------------------------------------------------------------------------
// Escaping and text clean-up
// ---------------------------------------------------------------------------

const ESCAPES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/** Safe for HTML text and for attribute values in double or single quotes. */
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** A description is a string or { type, value }; anything else → ''. */
function descriptionText(raw: unknown): string {
	if (typeof raw === 'string') return raw;
	if (raw && typeof raw === 'object' && typeof (raw as { value?: unknown }).value === 'string') {
		return (raw as { value: string }).value;
	}
	return '';
}

/** Shorten to at most `max` characters, at a word boundary, with an ellipsis. */
export function truncate(s: string, max: number): string {
	if (s.length <= max) return s;
	const cut = s.slice(0, max - 1);
	const space = cut.lastIndexOf(' ');
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!-]+$/, '')}…`;
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	'#39': "'",
	nbsp: ' '
};

/**
 * Descriptions are free text: Open Library uses markdown links and reference
 * lists after a "----------" rule; Google uses HTML (<p>, <b>, <br>, &amp;).
 * Keep the readable text only (plain, unescaped: escape when writing it out).
 */
export function cleanDescription(raw: unknown, max = 400): string {
	let s = descriptionText(raw);
	s = s.split(/\n\s*-{3,}\s*\n?/)[0]; // drop "----------" and the reference list after it
	s = s
		.replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, ' ') // drop script/style blocks with their contents
		.replace(/<[^>]*>/g, ' ') // drop any other tags
		.replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, e: string) => ENTITIES[e]) // a few entities
		.replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, ' ') // again, in case entities hid a tag
		.replace(/<[^>]*>/g, ' ')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // markdown images → alt text
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // [text](url) → text
		.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1') // [text][1] → text
		.replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, '') // [1]: https://… reference lines
		.replace(/\(\[source\]\)|\[source\]/gi, '')
		.replace(/[*_`#>]+/g, '') // markdown emphasis and headings
		.replace(/\s+/g, ' ')
		.trim();
	return truncate(s, max);
}

const yearIn = (s: unknown): number | null => {
	const m = typeof s === 'string' ? s.match(/\b(\d{4})\b/) : null;
	return m ? Number(m[1]) : null;
};

// ---------------------------------------------------------------------------
// Open Library JSON
// ---------------------------------------------------------------------------

export interface ParsedWork {
	title: string;
	description: string;
	coverId: number | null;
	authorKeys: string[];
	firstPublishYear: number | null;
	/** Set when Open Library merged this work into another: the work ID to go to. */
	redirectTo: string | null;
}

/** /works/OL…W.json → the fields the page needs. */
export function parseWork(json: unknown, descriptionMax = 400): ParsedWork | null {
	if (!json || typeof json !== 'object') return null;
	const w = json as Record<string, unknown>;
	const type = (w.type as { key?: string } | undefined)?.key;
	if (type === '/type/redirect') {
		return {
			title: '',
			description: '',
			coverId: null,
			authorKeys: [],
			firstPublishYear: null,
			redirectTo: workIdFromKey(typeof w.location === 'string' ? w.location : null)
		};
	}
	if (typeof w.title !== 'string' || !w.title.trim()) return null;
	const covers = Array.isArray(w.covers) ? w.covers : [];
	const coverId = covers.find((c): c is number => typeof c === 'number' && c > 0) ?? null;
	const authorKeys = (Array.isArray(w.authors) ? w.authors : [])
		.map((a) => (a as { author?: { key?: unknown } })?.author?.key)
		.filter((k): k is string => typeof k === 'string' && /^\/authors\/OL\d+A$/.test(k));
	return {
		title: w.title.trim(),
		description: cleanDescription(w.description, descriptionMax),
		coverId,
		authorKeys: [...new Set(authorKeys)],
		firstPublishYear: yearIn(w.first_publish_date),
		redirectTo: null
	};
}

/** /authors/OL…A.json → the author's name, or null. */
export function parseAuthor(json: unknown): string | null {
	const name = (json as { name?: unknown } | null)?.name;
	return typeof name === 'string' && name.trim() ? name.trim() : null;
}

export interface SearchHit {
	id: string;
	title: string;
	authors: string[];
	year: number | null;
	coverId: number | null;
	/** A few of the work's ISBN-13s, for finding the same book on Google Books. */
	isbns: string[];
}

/** Search fields the book page and /b?q= ask for. */
// Not first_sentence: Open Library mixes it up across editions (Fantastic Mr Fox
// came back with a line from Charlie and the Chocolate Factory).
export const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,cover_i,isbn';

/** search.json → works with a valid ID. */
export function parseSearch(json: unknown): SearchHit[] {
	const docs = (json as { docs?: unknown } | null)?.docs;
	if (!Array.isArray(docs)) return [];
	const hits: SearchHit[] = [];
	for (const d of docs as Record<string, unknown>[]) {
		const id = workIdFromKey(typeof d?.key === 'string' ? d.key : null);
		if (!id || typeof d.title !== 'string') continue;
		hits.push({
			id,
			title: d.title,
			authors: Array.isArray(d.author_name)
				? d.author_name.filter((a): a is string => typeof a === 'string')
				: [],
			year: typeof d.first_publish_year === 'number' ? d.first_publish_year : null,
			coverId: typeof d.cover_i === 'number' && d.cover_i > 0 ? d.cover_i : null,
			isbns: (Array.isArray(d.isbn) ? d.isbn : [])
				.filter((i): i is string => typeof i === 'string' && /^97[89]\d{10}$/.test(i))
				.slice(0, 5)
		});
	}
	return hits;
}

export const olCoverUrl = (coverId: number, size: 'S' | 'M' | 'L' = 'L') =>
	`https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;

// ---------------------------------------------------------------------------
// Google Books JSON
// ---------------------------------------------------------------------------

export interface GoogleVolume {
	id: string;
	title: string;
	authors: string[];
	year: number | null;
	description: string;
	cover: string | null;
	isbns: string[];
	/** Google's categories ("Fiction / Thrillers / Suspense"); untrusted. */
	categories: string[];
}

/** Google's cover links: https, no page-curl effect, the largest size it offers. */
function googleCover(links: Record<string, unknown> | undefined): string | null {
	if (!links) return null;
	for (const k of ['extraLarge', 'large', 'medium', 'small', 'thumbnail', 'smallThumbnail']) {
		const u = links[k];
		if (typeof u === 'string' && /^https?:\/\/books\.google(usercontent)?\.com\//.test(u)) {
			return u.replace(/^http:/, 'https:').replace(/&edge=curl/, '');
		}
	}
	return null;
}

/** A Google Books volume (from /volumes/<id> or a search item) → what the page needs. */
export function parseGoogleVolume(json: unknown, descriptionMax = 400): GoogleVolume | null {
	const v = json as { id?: unknown; volumeInfo?: Record<string, unknown> } | null;
	const i = v?.volumeInfo;
	if (!v || typeof v.id !== 'string' || !GOOGLE_ID.test(v.id) || !i) return null;
	if (typeof i.title !== 'string' || !i.title.trim()) return null;
	const ids = Array.isArray(i.industryIdentifiers)
		? (i.industryIdentifiers as { type?: unknown; identifier?: unknown }[])
		: [];
	return {
		id: v.id,
		title: i.title.trim(),
		authors: Array.isArray(i.authors)
			? i.authors.filter((a): a is string => typeof a === 'string')
			: [],
		year: yearIn(i.publishedDate),
		description: cleanDescription(i.description, descriptionMax),
		cover: googleCover(i.imageLinks as Record<string, unknown> | undefined),
		isbns: ids
			.filter((x) => x.type === 'ISBN_13' && typeof x.identifier === 'string')
			.map((x) => x.identifier as string),
		categories: Array.isArray(i.categories)
			? i.categories.filter((c): c is string => typeof c === 'string')
			: []
	};
}

/** volumes?q=… → its volumes. */
export function parseGoogleSearch(json: unknown, descriptionMax = 400): GoogleVolume[] {
	const items = (json as { items?: unknown } | null)?.items;
	return Array.isArray(items)
		? items.map((v) => parseGoogleVolume(v, descriptionMax)).filter((v): v is GoogleVolume => !!v)
		: [];
}

/**
 * The Google volume that is the same book as an Open Library work: one sharing
 * an ISBN, or one whose title and an author clearly agree. Never a guess: a
 * wrong description is worse than none.
 */
export function pickGoogleMatch(
	volumes: GoogleVolume[],
	book: { title: string; authors: string[]; isbns: string[] }
): GoogleVolume | null {
	const byIsbn = volumes.find((v) => v.isbns.some((i) => book.isbns.includes(i)));
	if (byIsbn) return byIsbn;
	return (
		volumes.find(
			(v) =>
				titlesMatch(v.title, book.title) && v.authors.some((a) => authorsMatch(a, book.authors))
		) ?? null
	);
}

/** The Google Books query for a work: by ISBN when it has one, else title + author. */
export function googleQueryFor(book: {
	title: string;
	authors: string[];
	isbns: string[];
}): string {
	if (book.isbns.length) return `isbn:${book.isbns[0]}`;
	const clean = (s: string) => s.replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
	const title = clean(book.title.split(/[:(]/)[0]);
	return book.authors[0]
		? `intitle:"${title}" inauthor:"${clean(book.authors[0])}"`
		: `intitle:"${title}"`;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export interface PublicBook {
	ref: BookRef;
	title: string;
	authors: string[];
	year: number | null;
	/** "First published" (Open Library's work) or "Published" (a Google edition). */
	yearLabel: string;
	description: string;
	cover: string | null;
	/** Where the details came from, for the "Open in …" link and credit line. */
	sourceName: string;
	sourceUrl: string;
	credit: string;
}

export const openLibraryUrl = (id: string) => `https://openlibrary.org/works/${id}`;
export const googleBooksUrl = (id: string) => `https://books.google.com/books?id=${id}`;

/**
 * An Open Library book from its work record (optional: Open Library refuses it
 * to some hosting networks), author names and search hit, with the description
 * from the matching Google volume when the record has none.
 */
export function toPublicBook(
	id: string,
	work: ParsedWork | null,
	authorNames: (string | null)[],
	hit: SearchHit | null,
	google: GoogleVolume | null = null
): PublicBook | null {
	const title = work?.title || hit?.title;
	if (!title) return null;
	const authors = authorNames.filter((a): a is string => !!a);
	const coverId = work?.coverId ?? hit?.coverId ?? null;
	const description = work?.description || google?.description || '';
	return {
		ref: { source: 'ol', id },
		title,
		authors: authors.length ? authors : (hit?.authors.slice(0, 3) ?? []),
		year: hit?.year ?? work?.firstPublishYear ?? null,
		yearLabel: 'First published',
		description,
		cover: coverId ? olCoverUrl(coverId, 'L') : (google?.cover ?? null),
		sourceName: 'Open Library',
		sourceUrl: openLibraryUrl(id),
		credit:
			google && (description === google.description || !coverId)
				? 'Book details from Open Library and Google Books.'
				: 'Book details from Open Library.'
	};
}

/** A Google Books volume as a page. */
export function googleToPublicBook(v: GoogleVolume): PublicBook {
	return {
		ref: { source: 'google', id: v.id },
		title: v.title,
		authors: v.authors.slice(0, 3),
		year: v.year,
		yearLabel: 'Published',
		description: v.description,
		cover: v.cover,
		sourceName: 'Google Books',
		sourceUrl: googleBooksUrl(v.id),
		credit: 'Book details from Google Books.'
	};
}

const byline = (b: { authors: string[] }) =>
	b.authors.length > 2 ? `${b.authors.slice(0, 2).join(', ')} and others` : b.authors.join(' and ');

export interface MetaTag {
	/** "property" for Open Graph, "name" for Twitter and description. */
	attr: 'property' | 'name';
	key: string;
	content: string;
}

/** Open Graph and Twitter tags for a book, values unescaped. */
export function buildMeta(book: PublicBook, pageUrl: string): MetaTag[] {
	const title = book.authors.length ? `${book.title} by ${byline(book)}` : book.title;
	const description =
		truncate(book.description, 200) ||
		[
			book.authors.length ? `By ${byline(book)}` : '',
			book.year ? `${book.yearLabel} ${book.year}` : ''
		]
			.filter(Boolean)
			.join('. ') ||
		'A book on Good Pages';
	const tags: MetaTag[] = [
		{ attr: 'name', key: 'description', content: description },
		{ attr: 'property', key: 'og:type', content: 'book' },
		{ attr: 'property', key: 'og:site_name', content: 'Good Pages' },
		{ attr: 'property', key: 'og:title', content: title },
		{ attr: 'property', key: 'og:description', content: description },
		{ attr: 'property', key: 'og:url', content: pageUrl },
		{ attr: 'name', key: 'twitter:card', content: book.cover ? 'summary_large_image' : 'summary' },
		{ attr: 'name', key: 'twitter:title', content: title },
		{ attr: 'name', key: 'twitter:description', content: description }
	];
	if (book.cover) {
		tags.push(
			{ attr: 'property', key: 'og:image', content: book.cover },
			{ attr: 'property', key: 'og:image:alt', content: `Cover of ${book.title}` },
			{ attr: 'name', key: 'twitter:image', content: book.cover }
		);
	}
	return tags;
}

export const metaHtml = (tags: MetaTag[]) =>
	tags
		.map((t) => `<meta ${t.attr}="${escapeHtml(t.key)}" content="${escapeHtml(t.content)}">`)
		.join('\n');

const STYLE = `
:root{color-scheme:light dark;--bg:#f4f5f9;--card:#fff;--text:#14161c;--muted:#5d6270;--line:#e1e3ea;--accent:#4a4ce8;--accent-text:#3b3dc9;--inset:#eceef3}
@media (prefers-color-scheme:dark){:root{--bg:#070a12;--card:#141824;--text:#eef0f6;--muted:#a3a8b6;--line:#262b38;--accent:#8ea2ff;--accent-text:#9fb0ff;--inset:#1b2030}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent-text)}
.wrap{max-width:40rem;margin:0 auto;padding:1rem}
.top{display:flex;align-items:center;justify-content:space-between;padding:.25rem 0 1rem}
.brand{font-weight:800;color:var(--text);text-decoration:none}
.book{display:flex;gap:1rem;align-items:flex-start}
.cover{width:7.5rem;flex:none;aspect-ratio:2/3;object-fit:cover;border-radius:.5rem;background:var(--inset);box-shadow:0 2px 10px rgba(0,0,0,.15)}
h1{margin:0 0 .25rem;font-size:1.5rem;line-height:1.2}
.by{margin:0;color:var(--muted)}
.year{margin:.25rem 0 0;color:var(--muted);font-size:.9rem}
.desc{margin:1.25rem 0;white-space:pre-line}
.src{display:inline-block;margin:.25rem 0 1.5rem;font-weight:600}
form{display:flex;gap:.5rem;margin:1rem 0;padding-top:1rem;border-top:1px solid var(--line)}
label{position:absolute;left:-9999px}
input{flex:1;min-width:0;font:inherit;padding:.6rem .8rem;border:1px solid var(--line);border-radius:.6rem;background:var(--card);color:var(--text)}
button{font:inherit;font-weight:600;padding:.6rem 1rem;border:0;border-radius:999px;background:var(--accent);color:#fff}
@media (prefers-color-scheme:dark){button{color:#0b0d14}}
.note{color:var(--muted);font-size:.85rem}
.results{list-style:none;margin:0;padding:0}
.results li{border-bottom:1px solid var(--line)}
.results a{display:flex;gap:.75rem;align-items:center;padding:.6rem 0;color:inherit;text-decoration:none}
.results img,.results .ph{width:2.5rem;flex:none;aspect-ratio:2/3;object-fit:cover;border-radius:.3rem;background:var(--inset)}
.results strong{display:block}
.results span{color:var(--muted);font-size:.9rem}
@media (max-width:30rem){.cover{width:6rem}h1{font-size:1.3rem}}
`;

function shell(opts: { title: string; head?: string; body: string; origin: string }): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
${opts.head ?? ''}
<style>${STYLE}</style>
</head>
<body>
<div class="wrap">
<header class="top"><a class="brand" href="${escapeHtml(opts.origin)}/">Good Pages</a></header>
<main>
${opts.body}
</main>
</div>
</body>
</html>
`;
}

function searchForm(query = ''): string {
	return `<form action="/b" method="get" role="search">
<label for="q">Search for another book</label>
<input id="q" name="q" type="search" placeholder="Search for another book" value="${escapeHtml(query)}" maxlength="100" autocomplete="off">
<button type="submit">Search</button>
</form>`;
}

/** The public book page. */
export function renderBookPage(book: PublicBook, origin: string): string {
	const pageUrl = bookShareUrl(book.ref, origin) ?? origin;
	const cover = book.cover
		? `<img class="cover" src="${escapeHtml(book.cover)}" alt="Cover of ${escapeHtml(book.title)}">`
		: `<div class="cover" aria-hidden="true"></div>`;
	return shell({
		title: book.authors.length
			? `${book.title} by ${byline(book)} · Good Pages`
			: `${book.title} · Good Pages`,
		origin,
		head: `${metaHtml(buildMeta(book, pageUrl))}\n<link rel="canonical" href="${escapeHtml(pageUrl)}">`,
		body: `<article>
<div class="book">
${cover}
<div>
<h1>${escapeHtml(book.title)}</h1>
${book.authors.length ? `<p class="by">${escapeHtml(byline(book))}</p>` : ''}
${book.year ? `<p class="year">${escapeHtml(book.yearLabel)} ${book.year}</p>` : ''}
</div>
</div>
${book.description ? `<p class="desc">${escapeHtml(book.description)}</p>` : ''}
<a class="src" href="${escapeHtml(book.sourceUrl)}" rel="noopener">Open in ${escapeHtml(book.sourceName)} →</a>
</article>
${searchForm()}
<p class="note">${escapeHtml(book.credit)}</p>`
	});
}

/** "Couldn't load this book" (or not found), with the search box. */
export function renderErrorPage(origin: string, message: string): string {
	return shell({
		title: 'Book not found · Good Pages',
		origin,
		head: '<meta name="robots" content="noindex">',
		body: `<h1>${escapeHtml(message)}</h1>
<p class="by">Try searching for it instead.</p>
${searchForm()}`
	});
}

/** /b?q=…: matching works, each linking to its public page. */
export function renderSearchPage(query: string, hits: SearchHit[], origin: string): string {
	const list = hits.length
		? `<ul class="results">${hits
				.map(
					(h) =>
						`<li><a href="/b/${escapeHtml(bookSlug({ source: 'ol', id: h.id }))}">${
							h.coverId
								? `<img src="${escapeHtml(olCoverUrl(h.coverId, 'S'))}" alt="" loading="lazy">`
								: '<span class="ph"></span>'
						}<div><strong>${escapeHtml(h.title)}</strong><span>${escapeHtml(
							[byline(h), h.year ? String(h.year) : ''].filter(Boolean).join(' · ')
						)}</span></div></a></li>`
				)
				.join('')}</ul>`
		: query
			? '<p class="by">No books found. Try another spelling.</p>'
			: '';
	return shell({
		title: query ? `“${query}” · Good Pages` : 'Search books · Good Pages',
		origin,
		head: '<meta name="robots" content="noindex">',
		body: `<h1>Search books</h1>
${searchForm(query)}
${list}`
	});
}
