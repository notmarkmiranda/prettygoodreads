/**
 * Public, shareable book pages: /b/<Open Library work ID>.
 *
 * Plain functions only (no Svelte, no Supabase, no env): the /b Vercel function
 * (api/b.ts) uses them to turn Open Library JSON into a full HTML page with
 * Open Graph tags, and the app uses bookShareUrl() to make the link. Nothing is
 * stored; the CDN cache is the only copy.
 */

/** An Open Library work ID, like OL45804W. */
export const WORK_ID = /^OL\d+W$/;

export const isWorkId = (id: unknown): id is string => typeof id === 'string' && WORK_ID.test(id);

/** "/works/OL45804W" (a search result's key) → "OL45804W"; anything else → null. */
export function workIdFromKey(key: string | null | undefined): string | null {
	const id = (key ?? '').replace(/^\/works\//, '');
	return isWorkId(id) ? id : null;
}

/**
 * The public link for a book: `${origin}/b/OL45804W`. The one place that knows
 * the link's shape, shared by the Share button and later features (e.g. an
 * agent sharing its picks). Null for anything that isn't a work ID.
 */
export function bookShareUrl(workId: string, origin: string): string | null {
	if (!isWorkId(workId)) return null;
	return `${origin.replace(/\/+$/, '')}/b/${workId}`;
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

/**
 * Open Library descriptions are free text: markdown links, reference lists
 * after a "----------" rule, and sometimes HTML. Keep the readable text only
 * (plain, unescaped: escape when writing it out).
 */
export function cleanDescription(raw: unknown, max = 400): string {
	let s = descriptionText(raw);
	s = s.split(/\n\s*-{3,}\s*\n?/)[0]; // drop "----------" and the reference list after it
	s = s
		.replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, ' ') // drop script/style blocks with their contents
		.replace(/<[^>]*>/g, ' ') // drop any other tags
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

const yearIn = (s: unknown): number | null => {
	const m = typeof s === 'string' ? s.match(/\b(\d{4})\b/) : null;
	return m ? Number(m[1]) : null;
};

/** /works/OL…W.json → the fields the page needs. */
export function parseWork(json: unknown): ParsedWork | null {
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
		description: cleanDescription(w.description),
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
	/** The book's first sentence, when the index has one: a short description stand-in. */
	firstSentence: string;
}

/** Search fields the book page and /b?q= ask for. */
export const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,cover_i,first_sentence';

/** search.json → works with a valid ID (used for the year/authors fallback and /b?q=). */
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
			firstSentence: cleanDescription(
				Array.isArray(d.first_sentence) ? d.first_sentence[0] : d.first_sentence,
				300
			)
		});
	}
	return hits;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export interface PublicBook {
	id: string;
	title: string;
	authors: string[];
	year: number | null;
	description: string;
	coverId: number | null;
}

export const coverUrl = (coverId: number, size: 'S' | 'M' | 'L' = 'L') =>
	`https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;

export const openLibraryUrl = (id: string) => `https://openlibrary.org/works/${id}`;

/** Combine the work, its authors and the search fallback into what the page shows. */
export function toPublicBook(
	id: string,
	work: ParsedWork | null,
	authorNames: (string | null)[],
	hit: SearchHit | null
): PublicBook | null {
	const title = work?.title || hit?.title;
	if (!title) return null;
	const authors = authorNames.filter((a): a is string => !!a);
	return {
		id,
		title,
		authors: authors.length ? authors : (hit?.authors.slice(0, 3) ?? []),
		year: hit?.year ?? work?.firstPublishYear ?? null,
		description: work?.description || hit?.firstSentence || '',
		coverId: work?.coverId ?? hit?.coverId ?? null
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
			book.year ? `First published ${book.year}` : ''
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
		{
			attr: 'name',
			key: 'twitter:card',
			content: book.coverId ? 'summary_large_image' : 'summary'
		},
		{ attr: 'name', key: 'twitter:title', content: title },
		{ attr: 'name', key: 'twitter:description', content: description }
	];
	if (book.coverId) {
		const img = coverUrl(book.coverId, 'L');
		tags.push(
			{ attr: 'property', key: 'og:image', content: img },
			{ attr: 'property', key: 'og:image:alt', content: `Cover of ${book.title}` },
			{ attr: 'name', key: 'twitter:image', content: img }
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
.ol{display:inline-block;margin:.25rem 0 1.5rem;font-weight:600}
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
	const pageUrl = bookShareUrl(book.id, origin) ?? origin;
	const cover = book.coverId
		? `<img class="cover" src="${escapeHtml(coverUrl(book.coverId, 'L'))}" alt="Cover of ${escapeHtml(book.title)}">`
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
${book.year ? `<p class="year">First published ${book.year}</p>` : ''}
</div>
</div>
${book.description ? `<p class="desc">${escapeHtml(book.description)}</p>` : ''}
<a class="ol" href="${escapeHtml(openLibraryUrl(book.id))}" rel="noopener">Open in Open Library →</a>
</article>
${searchForm()}
<p class="note">Book details from Open Library.</p>`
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
						`<li><a href="/b/${escapeHtml(h.id)}">${
							h.coverId
								? `<img src="${escapeHtml(coverUrl(h.coverId, 'S'))}" alt="" loading="lazy">`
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
