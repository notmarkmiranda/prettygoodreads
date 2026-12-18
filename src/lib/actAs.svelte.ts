/**
 * "Act as" for the app's owner (Mark): a real, read-and-write session as any
 * other person, like an admin console's "sign in as user". Owner only.
 *
 * The reading-act-as Edge Function checks the caller is the owner and hands back a one-time
 * sign-in token for the person; exchanging it signs this browser in as them, so
 * every screen and save works exactly as it does for them, under their own RLS.
 * The admin's own session is kept aside and restored on exit.
 *
 * Kept in localStorage alongside Supabase's session, so the red banner survives
 * a reload or a closed tab for as long as the borrowed session does. Other tabs
 * on this site share that session, so they act as the person too.
 */
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface ActAsState {
	/** The person being acted as. */
	userId: string;
	email: string;
	/** The admin's own session, restored on exit. */
	admin: { access_token: string; refresh_token: string; email: string };
}

const KEY = 'pgr-act-as';

function restore(): ActAsState | null {
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as ActAsState) : null;
	} catch {
		return null;
	}
}

function persist(s: ActAsState | null) {
	try {
		if (s) localStorage.setItem(KEY, JSON.stringify(s));
		else localStorage.removeItem(KEY);
	} catch {
		/* private mode: acting still works until reload */
	}
}

export const actAs = $state<{ current: ActAsState | null }>({ current: restore() });

/** Sign this browser in as the person. Throws with the function's message. */
export async function startActAs(target: { userId: string; email: string }): Promise<void> {
	const { data: own } = await supabase.auth.getSession();
	const me = own.session;
	if (!me) throw new Error('Not signed in');

	const { data, error } = await supabase.functions.invoke('reading-act-as', {
		body: { user_id: target.userId }
	});
	if (error) {
		// FunctionsHttpError carries the response; show the function's own message.
		const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
		throw new Error(body?.error ?? error.message);
	}
	const { token_hash, email } = data as { token_hash: string; email: string };

	// Record the way back before switching, so a failure part-way can still exit.
	const state: ActAsState = {
		userId: target.userId,
		email,
		admin: {
			access_token: me.access_token,
			refresh_token: me.refresh_token,
			email: me.user.email ?? ''
		}
	};
	actAs.current = state;
	persist(state);

	const { error: otpError } = await supabase.auth.verifyOtp({ token_hash, type: 'magiclink' });
	if (otpError) {
		await stopActAs();
		throw new Error(otpError.message);
	}
}

/**
 * End the borrowed session (only this browser's; the person's own devices stay
 * signed in) and switch back to the admin.
 */
export async function stopActAs(): Promise<void> {
	const s = actAs.current;
	actAs.current = null;
	persist(null);
	if (!s) return;
	const { data } = await supabase.auth.getSession();
	if (data.session?.user.id === s.userId) await supabase.auth.signOut({ scope: 'local' });
	const { error } = await supabase.auth.setSession(s.admin);
	// If the saved session has expired, the admin just signs in again.
	if (error) await supabase.auth.signOut({ scope: 'local' });
}

/** True when the signed-in session is the borrowed one. */
export function isActingAs(session: Session | null): boolean {
	return !!actAs.current && session?.user.id === actAs.current.userId;
}

/** Forget a stale act-as record (e.g. the borrowed session expired or was signed out). */
export function clearActAs(): void {
	actAs.current = null;
	persist(null);
}
