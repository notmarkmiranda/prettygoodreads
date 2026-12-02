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

/** "just now", "5 min ago", "3 hr ago", "2 days ago", then a date. */
export function timeAgo(iso: string | null | undefined, now: Date = new Date()): string {
	if (!iso) return 'never';
	const mins = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
	if (mins < 1) return 'just now';
	if (mins < 60) return `${mins} min ago`;
	const hrs = Math.floor(mins / 60);
	if (hrs < 24) return `${hrs} hr ago`;
	const days = Math.floor(hrs / 24);
	if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
	return formatDate(iso.slice(0, 10));
}
