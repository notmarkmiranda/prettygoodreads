/**
 * Reads for "Your Year in Pages". Read-only, and View as aware: books and
 * progress come through data.ts (readFrom), and a saved recap through the
 * admin's read-only function while viewing.
 */
import { db } from './supabase';
import { viewing } from './viewAs.svelte.ts';
import { loadSettings, settings } from './settings.svelte.ts';
import { listBooks, listProgress } from './data.ts';
import { localToday, type ISODate } from './progress.ts';
import type { YearFacts } from './contracts/yearFacts.ts';
import { buildYearFacts, recapCutoff, savedFacts, type YearBook } from './yearInPages.ts';

/** The admin's recap cutoff (month, day); the defaults if it can't be read. */
async function cutoffSetting(): Promise<{ month: number; day: number }> {
	try {
		const { data, error } = await db()
			.from('app_settings')
			.select('recap_cutoff_month, recap_cutoff_day')
			.maybeSingle();
		if (!error && data)
			return { month: Number(data.recap_cutoff_month), day: Number(data.recap_cutoff_day) };
	} catch {
		/* use the defaults */
	}
	return { month: 12, day: 22 };
}

/** This year's saved recap row, if any (owner, or the viewed reader's). */
async function savedRecap(year: number): Promise<{ status: unknown; facts: unknown } | null> {
	try {
		const t = viewing();
		const res = t
			? await db()
					.rpc('admin_view_year_recap', { p_user: t.userId, p_year: year })
					.select('status, facts')
					.maybeSingle()
			: await db().from('year_recaps').select('status, facts').eq('year', year).maybeSingle();
		if (res.error) return null;
		return res.data as { status: unknown; facts: unknown } | null;
	} catch {
		return null;
	}
}

export interface LoadedYear {
	facts: YearFacts;
	/** 'saved': the frozen facts of this year's ready recap. */
	source: 'saved' | 'computed';
	/** The cutoff hasn't passed yet: the year so far. */
	soFar: boolean;
}

/** A year's facts, or null for a year that hasn't started. */
export async function loadYear(
	year: number,
	today: ISODate = localToday()
): Promise<LoadedYear | null> {
	const current = year === Number(today.slice(0, 4));
	const setting = current ? await cutoffSetting() : null;
	const cutoff = recapCutoff(year, today, setting?.month, setting?.day);
	if (!cutoff) return null;

	if (current) {
		const saved = savedFacts(await savedRecap(year), year);
		if (saved) return { facts: saved, source: 'saved', soFar: false };
	}

	const [books, days] = await Promise.all([listBooks(), listProgress(), loadSettings()]);
	const facts = buildYearFacts(
		{
			// Rows carry finished_on_estimated once the column exists.
			books: books as unknown as YearBook[],
			days,
			// Your own name; not shown while viewing someone else.
			displayName: viewing() ? null : settings.display_name
		},
		year,
		cutoff
	);
	// Before the end of the admin's cutoff day, the current year is still going.
	const full = recapCutoff(year, `${year}-12-31`, setting?.month, setting?.day);
	return { facts, source: 'computed', soFar: current && !!full && today <= full };
}
