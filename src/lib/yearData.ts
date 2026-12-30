/**
 * Reads for "Your Year in Pages". Read-only, and View as aware: books,
 * progress and a saved recap come through data.ts (readFrom, and the admin's
 * read-only function while viewing).
 */
import { db } from './supabase';
import { viewing } from './viewAs.svelte.ts';
import { loadSettings, settings } from './settings.svelte.ts';
import { getYearRecap, listBooks, listProgress, type SavedRecap } from './data.ts';
import { localToday, type ISODate } from './progress.ts';
import type { YearFacts } from './contracts/yearFacts.ts';
import {
	buildYearFacts,
	finishedSinceRecap,
	recapCutoff,
	savedFacts,
	type SinceRecap,
	type YearBook
} from './yearInPages.ts';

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

export interface LoadedYear {
	facts: YearFacts;
	/** 'saved': the frozen facts of this year's ready recap. */
	source: 'saved' | 'computed';
	/** The cutoff hasn't passed yet: the year so far. */
	soFar: boolean;
	/** The year's saved recap row (any status), for its AI copy and reactions. */
	recap: SavedRecap | null;
	/** The admin's cutoff date for this year (the current year only). */
	cutoff: ISODate | null;
	/** Current year after the cutoff: books finished since (shown live, never frozen or shared). */
	sinceRecap: SinceRecap | null;
}

/** The admin's cutoff date for a year, whether or not it has passed. */
export async function yearCutoff(year: number): Promise<ISODate | null> {
	const setting = await cutoffSetting();
	return recapCutoff(year, `${year}-12-31`, setting.month, setting.day);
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

	// A recap built in its December stays frozen, in January too.
	const recap = await getYearRecap(year);
	const full = current ? recapCutoff(year, `${year}-12-31`, setting?.month, setting?.day) : null;
	const saved = savedFacts(recap, year);
	if (saved) {
		// The current year past its cutoff, and past years for good, list the books
		// finished after the recap (Mark, Dec 30).
		const since =
			!current || (full && today > full)
				? finishedSinceRecap(await listBooks(), year, saved.cutoff, today)
				: null;
		return { facts: saved, source: 'saved', soFar: false, recap, cutoff: full, sinceRecap: since };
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
	return {
		facts,
		source: 'computed',
		soFar: current && !!full && today <= full,
		recap,
		cutoff: full,
		sinceRecap: finishedSinceRecap(books, year, full, today)
	};
}
