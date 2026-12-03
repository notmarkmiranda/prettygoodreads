/**
 * Per-user settings (reading.settings). library_holds is the feature flag for
 * every library-hold / Libby / OverDrive feature; it's off unless turned on in
 * Settings, so other people using the app never see hold fields.
 */
import { db } from './supabase';
import { assertWritable } from './viewAs.svelte.ts';

export interface Settings {
	library_holds: boolean;
	loan_days: number;
	/** Lets the app admin open a read-only View as of your library. */
	allow_admin_view: boolean;
	/** Your name on recommendations you send ("Recommended by Mark"). */
	display_name: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
	library_holds: false,
	loan_days: 21,
	allow_admin_view: false,
	display_name: null
};

export const settings = $state<
	Settings & { loaded: boolean; isAdmin: boolean; admin_viewed_at: string | null }
>({
	...DEFAULT_SETTINGS,
	loaded: false,
	// When the admin last opened View as for you (set by the database).
	admin_viewed_at: null,
	// Only controls whether the Admin link shows; the database enforces access.
	isAdmin: false
});

let loading: Promise<void> | null = null;

/**
 * Load once per session. On someone's first sign-in there's no row yet: save the
 * defaults, which also marks them as a Good Pages user (the admin dashboard
 * lists people with a settings row or books, not every account in the project).
 */
export function loadSettings(): Promise<void> {
	loading ??= (async () => {
		const [{ data, error }, admin] = await Promise.all([
			db()
				.from('settings')
				.select('library_holds, loan_days, allow_admin_view, admin_viewed_at, display_name')
				.maybeSingle(),
			db().from('admins').select('user_id').maybeSingle()
		]);
		if (!error && data) {
			settings.library_holds = !!data.library_holds;
			settings.loan_days = Number(data.loan_days) || DEFAULT_SETTINGS.loan_days;
			settings.allow_admin_view = !!data.allow_admin_view;
			settings.display_name = (data.display_name as string | null) ?? null;
			settings.admin_viewed_at = (data.admin_viewed_at as string | null) ?? null;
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
	assertWritable();
	const next = { ...pick(settings), ...patch };
	const { error } = await db()
		.from('settings')
		.upsert({ ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
	if (error) throw new Error(error.message);
	Object.assign(settings, next);
}

export function resetSettings() {
	Object.assign(settings, DEFAULT_SETTINGS, {
		loaded: false,
		isAdmin: false,
		admin_viewed_at: null
	});
	loading = null;
}

/** While viewing someone's library, screens follow their hold settings. */
export function applyViewedSettings(s: { library_holds: boolean; loan_days: number }) {
	settings.library_holds = s.library_holds;
	settings.loan_days = s.loan_days;
}

const pick = (s: Settings): Settings => ({
	library_holds: s.library_holds,
	loan_days: s.loan_days,
	allow_admin_view: s.allow_admin_view,
	display_name: s.display_name
});
