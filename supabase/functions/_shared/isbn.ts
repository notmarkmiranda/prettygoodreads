// GENERATED from src/lib/isbn.ts by scripts/sync-functions-shared.mjs. Do not edit.
/**
 * ISBN parsing. A book has an ISBN-10 and/or an ISBN-13 for the same edition;
 * every ISBN-10 converts to an ISBN-13 ("978" + first 9 digits + new check
 * digit), so the app stores and looks up the 13-digit form.
 */

function isbn10Valid(d: string): boolean {
	let sum = 0;
	for (let i = 0; i < 10; i++) {
		const c = d[i];
		const v = c === 'X' ? 10 : Number(c);
		if (c === 'X' && i !== 9) return false;
		sum += v * (10 - i);
	}
	return sum % 11 === 0;
}

function isbn13Check(first12: string): string {
	let sum = 0;
	for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
	return String((10 - (sum % 10)) % 10);
}

/** ISBN-10 → ISBN-13 (no validation). */
export function isbn10To13(isbn10: string): string {
	const body = '978' + isbn10.slice(0, 9);
	return body + isbn13Check(body);
}

/**
 * The ISBN-13 for text that is exactly one valid ISBN (10 or 13 digits;
 * spaces, dashes and an "ISBN" prefix allowed), else null.
 */
export function parseIsbn(text: string): string | null {
	const d = text
		.trim()
		.replace(/^isbn(-1[03])?:?/i, '')
		.replace(/[\s-]/g, '')
		.toUpperCase();
	if (/^\d{9}[\dX]$/.test(d)) return isbn10Valid(d) ? isbn10To13(d) : null;
	if (/^97[89]\d{10}$/.test(d)) return isbn13Check(d.slice(0, 12)) === d[12] ? d : null;
	return null;
}
