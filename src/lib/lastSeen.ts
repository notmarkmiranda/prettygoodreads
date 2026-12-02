/**
 * Records when you last opened the app, for "Last seen" on the admin
 * dashboard. At most every 15 minutes, only your own settings row, and never
 * while the admin is viewing someone else's library.
 */
import { db } from './supabase';
import { viewing } from './viewAs.svelte.ts';

const EVERY_MS = 15 * 60 * 1000;
let lastSent = 0;

export async function touchLastSeen(now = Date.now()): Promise<void> {
	if (viewing() || now - lastSent < EVERY_MS) return;
	lastSent = now;
	const cutoff = new Date(now - EVERY_MS).toISOString();
	// The filter keeps other tabs and devices from writing more often than needed.
	await db()
		.from('settings')
		.update({ last_seen_at: new Date(now).toISOString() })
		.or(`last_seen_at.is.null,last_seen_at.lt.${cutoff}`)
		.then(
			() => {},
			() => {}
		);
}
