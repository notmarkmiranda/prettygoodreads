import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

/** Reactive auth state shared across the app. */
export const auth = $state<{ session: Session | null; ready: boolean }>({
	session: null,
	ready: false
});

let started = false;

export function startAuth() {
	if (started) return;
	started = true;
	supabase.auth.getSession().then(({ data }) => {
		auth.session = data.session;
		auth.ready = true;
	});
	supabase.auth.onAuthStateChange((_event, session) => {
		auth.session = session;
		auth.ready = true;
	});
}

/**
 * Step 1: email a 6-digit code. A new email gets an account: sign-in is sign-up.
 * (Their reading.settings row is created on first load; see loadSettings.)
 */
export async function sendCode(email: string) {
	const { error } = await supabase.auth.signInWithOtp({
		email: email.trim(),
		options: { shouldCreateUser: true }
	});
	if (error) throw error;
}

/** Step 2: verify the code from the email. */
export async function verifyCode(email: string, token: string) {
	const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'email' });
	if (error) throw error;
}

/** Sign out on this device only; the account stays signed in on its other devices. */
export async function signOut() {
	await supabase.auth.signOut({ scope: 'local' });
}
