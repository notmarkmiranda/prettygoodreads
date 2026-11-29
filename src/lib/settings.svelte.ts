/**
 * Per-user settings (reading.settings). library_holds is the feature flag for
 * every library-hold / Libby / OverDrive feature; it's off unless turned on in
 * Settings, so other people using the app never see hold fields.
 */
import { db } from './supabase';

export interface Settings {
	library_holds: boolean;
	loan_days: number;
}

export const DEFAULT_SETTINGS: Settings = { library_holds: false, loan_days: 21 };

export const settings = $state<Settings & { loaded: boolean }>({
	...DEFAULT_SETTINGS,
	loaded: false
});

let loading: Promise<void> | null = null;

/** Load once per session; a missing row means defaults. */
export function loadSettings(): Promise<void> {
	loading ??= (async () => {
		const { data, error } = await db()
			.from('settings')
			.select('library_holds, loan_days')
			.maybeSingle();
		if (!error && data) {
			settings.library_holds = !!data.library_holds;
			settings.loan_days = Number(data.loan_days) || DEFAULT_SETTINGS.loan_days;
		}
		settings.loaded = true;
	})();
	return loading;
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
	const next = { ...pick(settings), ...patch };
	const { error } = await db()
		.from('settings')
		.upsert({ ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
	if (error) throw new Error(error.message);
	Object.assign(settings, next);
}

export function resetSettings() {
	Object.assign(settings, DEFAULT_SETTINGS, { loaded: false });
	loading = null;
}

const pick = (s: Settings): Settings => ({
	library_holds: s.library_holds,
	loan_days: s.loan_days
});
