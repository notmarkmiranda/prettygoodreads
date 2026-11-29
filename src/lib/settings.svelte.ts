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

export const settings = $state<Settings & { loaded: boolean; isAdmin: boolean }>({
	...DEFAULT_SETTINGS,
	loaded: false,
	// Only controls whether the Admin link shows; the database enforces access.
	isAdmin: false
});

let loading: Promise<void> | null = null;

/**
 * Load once per session. On someone's first sign-in there's no row yet: save the
 * defaults, which also marks them as a Pretty Good Reads user (the admin dashboard
 * lists people with a settings row or books, not every account in the project).
 */
export function loadSettings(): Promise<void> {
	loading ??= (async () => {
		const [{ data, error }, admin] = await Promise.all([
			db().from('settings').select('library_holds, loan_days').maybeSingle(),
			db().from('admins').select('user_id').maybeSingle()
		]);
		if (!error && data) {
			settings.library_holds = !!data.library_holds;
			settings.loan_days = Number(data.loan_days) || DEFAULT_SETTINGS.loan_days;
		} else if (!error && !data) {
			await db()
				.from('settings')
				.insert({ ...DEFAULT_SETTINGS });
		}
		// RLS only shows your own admins row, so this is true for the admin alone.
		settings.isAdmin = !admin.error && !!admin.data;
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
	Object.assign(settings, DEFAULT_SETTINGS, { loaded: false, isAdmin: false });
	loading = null;
}

const pick = (s: Settings): Settings => ({
	library_holds: s.library_holds,
	loan_days: s.loan_days
});
