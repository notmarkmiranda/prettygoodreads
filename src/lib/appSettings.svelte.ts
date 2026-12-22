/**
 * The app-wide settings row, read once per session (see appSettings.ts). Until
 * it has loaded, and if it can't be read, AI features stay off.
 */
import { supabase, db } from './supabase';
import { toAppSettings, UNREADABLE_APP_SETTINGS, type AppSettings } from './appSettings.ts';

export const appSettings = $state<AppSettings & { loaded: boolean; available: boolean }>({
	...UNREADABLE_APP_SETTINGS,
	loaded: false,
	// The row was read (false: not there yet, or an error).
	available: false
});

let loading: Promise<AppSettings> | null = null;
let userId: string | null = null;

/** Load once per session; resolves with the settings (AI off on any error). */
export function loadAppSettings(): Promise<AppSettings> {
	loading ??= (async () => {
		const { data, error } = await db().from('app_settings').select('*').maybeSingle();
		const s = !error && data ? toAppSettings(data) : UNREADABLE_APP_SETTINGS;
		Object.assign(appSettings, s, { loaded: true, available: !error && !!data });
		return s;
	})();
	return loading;
}

/** After an admin saves: show the new values without a reload. */
export function applyAppSettings(s: AppSettings) {
	Object.assign(appSettings, s, { loaded: true, available: true });
	loading = Promise.resolve(s);
}

/** Forget on sign-out or a change of account, so the next session reads afresh. */
function reset() {
	Object.assign(appSettings, UNREADABLE_APP_SETTINGS, { loaded: false, available: false });
	loading = null;
}

supabase.auth.onAuthStateChange((_event, session) => {
	const id = session?.user.id ?? null;
	if (id !== userId) {
		userId = id;
		reset();
	}
});
