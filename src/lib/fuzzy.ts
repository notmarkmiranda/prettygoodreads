/**
 * Small fuzzy matcher for finding a book on your own shelf by title or author.
 * Forgives typos, dropped letters, partial words and word order:
 * "tmrow zevin" → "Tomorrow, and Tomorrow, and Tomorrow" by Gabrielle Zevin.
 * Every query word must match some word; better matches score higher.
 */

function normalize(s: string): string[] {
	return s
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '') // accents
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
		.split(' ')
		.filter(Boolean);
}

/** Letters of q appear in w in order (e.g. "tmrw" in "tomorrow"). */
function isSubsequence(q: string, w: string): boolean {
	let i = 0;
	for (const c of w) if (c === q[i]) i++;
	return i === q.length;
}

/** Edit distance, stopping early once it exceeds `max`. */
function editDistance(a: string, b: string, max: number): number {
	if (Math.abs(a.length - b.length) > max) return max + 1;
	let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		let rowMin = i;
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
			rowMin = Math.min(rowMin, cur[j]);
		}
		if (rowMin > max) return max + 1;
		prev = cur;
	}
	return prev[b.length];
}

/** How well one query word matches one text word: 0 (no match) to 1 (exact). */
function wordScore(q: string, w: string): number {
	if (w === q) return 1;
	if (w.startsWith(q)) return 0.9;
	if (w.includes(q)) return 0.7;
	const typos = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
	if (typos && editDistance(q, w.slice(0, Math.max(q.length, w.length)), typos) <= typos)
		return 0.6;
	if (q.length >= 3 && q[0] === w[0] && isSubsequence(q, w)) return 0.5;
	return 0;
}

/** Score text against a query; 0 means no match. */
export function fuzzyScore(query: string, text: string): number {
	const qs = normalize(query);
	if (qs.length === 0) return 0;
	const ws = normalize(text);
	let total = 0;
	for (const q of qs) {
		let best = 0;
		for (const w of ws) best = Math.max(best, wordScore(q, w));
		if (best === 0) return 0;
		total += best;
	}
	return total / qs.length;
}

/** Items matching the query, best first; ties keep their original order. */
export function fuzzyFilter<T>(items: T[], query: string, text: (item: T) => string): T[] {
	return items
		.map((item, i) => ({ item, i, score: fuzzyScore(query, text(item)) }))
		.filter((x) => x.score > 0)
		.sort((a, b) => b.score - a.score || a.i - b.i)
		.map((x) => x.item);
}
