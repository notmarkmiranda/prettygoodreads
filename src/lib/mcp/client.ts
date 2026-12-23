/**
 * The database client for one request, built from the caller's own access
 * token with the public (anon) key, so the owner-only row rules decide what
 * it can read. No other key is ever used here.
 */
import { createClient } from '@supabase/supabase-js';
import type { ReaderDb } from './db.ts';

export interface SupabaseEnv {
	url: string;
	anonKey: string;
}

/** PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY (publishable values). */
export function supabaseEnv(env: Record<string, string | undefined> = process.env): SupabaseEnv {
	const url = env.PUBLIC_SUPABASE_URL;
	const anonKey = env.PUBLIC_SUPABASE_ANON_KEY;
	if (!url || !anonKey)
		throw new Error('PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY must be set');
	return { url, anonKey };
}

export function readerClient(env: SupabaseEnv, token: string) {
	return createClient(env.url, env.anonKey, {
		global: { headers: { Authorization: `Bearer ${token}` } },
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
	});
}

export const readingSchema = (client: ReturnType<typeof readerClient>): ReaderDb =>
	client.schema('reading');

/**
 * Checks the token with Supabase Auth. Returns the reader's id, or null when
 * the token is missing, expired or invalid.
 */
export async function verifyReader(
	env: SupabaseEnv,
	token: string | undefined
): Promise<string | null> {
	if (!token || token.length > 4096) return null;
	const { data, error } = await readerClient(env, token).auth.getUser(token);
	if (error || !data?.user?.id) return null;
	return data.user.id;
}
