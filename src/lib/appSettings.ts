/**
 * App-wide settings (reading.app_settings, one row): the admin AI switch, pick
 * timings and the Year in Pages cutoff. Everyone signed in reads them; only
 * admins can save (the row rules enforce it). Pure helpers; the loader is in
 * appSettings.svelte.ts and the save in data.ts.
 */

export interface AppSettings {
	/** Off: no picks box, no Ask row, no agent calls at all. */
	ai_enabled: boolean;
	/** An unanswered set of picks is swapped after this many days. */
	pick_swap_days: number;
	/** A dismissed or swapped book can come back after this many days. */
	pick_cooldown_days: number;
	/** Year in Pages counts reading up to this month and day. */
	recap_cutoff_month: number;
	recap_cutoff_day: number;
}

/** The migration's defaults. */
export const DEFAULT_APP_SETTINGS: AppSettings = {
	ai_enabled: true,
	pick_swap_days: 14,
	pick_cooldown_days: 56,
	recap_cutoff_month: 12,
	recap_cutoff_day: 22
};

/**
 * When the row can't be read (table not there yet, offline), AI stays off:
 * the switch fails closed.
 */
export const UNREADABLE_APP_SETTINGS: AppSettings = { ...DEFAULT_APP_SETTINGS, ai_enabled: false };

/** A database row (numbers may arrive as strings) to AppSettings. */
export function toAppSettings(r: Record<string, unknown>): AppSettings {
	const num = (k: keyof AppSettings) => {
		const v = Number(r[k]);
		return Number.isFinite(v) ? v : (DEFAULT_APP_SETTINGS[k] as number);
	};
	return {
		ai_enabled: r.ai_enabled === true,
		pick_swap_days: num('pick_swap_days'),
		pick_cooldown_days: num('pick_cooldown_days'),
		recap_cutoff_month: num('recap_cutoff_month'),
		recap_cutoff_day: num('recap_cutoff_day')
	};
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** The same limits as the table's checks, in words; null when it's fine to save. */
export function appSettingsProblem(s: AppSettings): string | null {
	const whole = (v: number) => Number.isInteger(v);
	if (!whole(s.pick_swap_days) || s.pick_swap_days < 1 || s.pick_swap_days > 90)
		return 'Swap picks after 1 to 90 days.';
	if (!whole(s.pick_cooldown_days) || s.pick_cooldown_days < 0 || s.pick_cooldown_days > 365)
		return 'Cool-down is 0 to 365 days.';
	if (!whole(s.recap_cutoff_month) || s.recap_cutoff_month < 1 || s.recap_cutoff_month > 12)
		return 'Cutoff month is 1 to 12.';
	const maxDay = DAYS_IN_MONTH[s.recap_cutoff_month - 1];
	if (!whole(s.recap_cutoff_day) || s.recap_cutoff_day < 1 || s.recap_cutoff_day > maxDay)
		return `Cutoff day is 1 to ${maxDay} for that month.`;
	return null;
}
