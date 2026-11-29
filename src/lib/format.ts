import type { ISODate } from './progress.ts';

const fmt = (opts: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' });
const short = fmt({ month: 'short', day: 'numeric' });
const withYear = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
const monthYear = fmt({ month: 'long', year: 'numeric' });
const monthYearShort = fmt({ month: 'short', year: 'numeric' });

const asDate = (d: ISODate) => new Date(`${d}T00:00:00Z`);

/** "Dec 16", or "Dec 16, 2027" when not in the current year. */
export function formatDate(d: ISODate | null | undefined): string {
	if (!d) return '';
	const sameYear = d.slice(0, 4) === String(new Date().getFullYear());
	return (sameYear ? short : withYear).format(asDate(d));
}

/** "November 2026" from "2026-11". */
export function formatMonth(ym: string): string {
	return monthYear.format(asDate(`${ym}-01`));
}

/** "Nov 2026" from "2026-11". */
export function formatMonthShort(ym: string): string {
	return monthYearShort.format(asDate(`${ym}-01`));
}

/** 18 → "18%", 3.7313 → "3.7%". */
export function pct(n: number | null | undefined, digits = 0): string {
	if (n === null || n === undefined || Number.isNaN(n)) return '–';
	return `${Number(n.toFixed(digits))}%`;
}

export function plural(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? '' : 's'}`;
}
