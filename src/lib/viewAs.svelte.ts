/**
 * Read-only "View as" for the app admin. While viewing, data reads go through
 * the reading.admin_view_* functions (the database checks the caller is an
 * admin and the person opted in), and every write is refused here before it
 * reaches the database. Kept for the browser tab's session only.
 */
import { db } from './supabase';

export interface ViewAsTarget {
	userId: string;
	email: string;
}

const KEY = 'pgr-view-as';

function restore(): ViewAsTarget | null {
	try {
		const raw = sessionStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as ViewAsTarget) : null;
	} catch {
		return null;
	}
}

export const viewAs = $state<{ target: ViewAsTarget | null }>({ target: restore() });

/** The user being viewed, or null. */
export const viewing = () => viewAs.target;

export class ReadOnlyError extends Error {
	constructor() {
		super(`Read-only: you're viewing ${viewAs.target?.email ?? 'someone else'}'s library.`);
		this.name = 'ReadOnlyError';
	}
}

/** Call first in every write. */
export function assertWritable(): void {
	if (viewAs.target) throw new ReadOnlyError();
}

/** Checks access (and records the view for the person); returns their settings. */
export async function startViewAs(
	target: ViewAsTarget
): Promise<{ library_holds: boolean; loan_days: number }> {
	const { data, error } = await db().rpc('admin_view_start', { p_user: target.userId });
	if (error) throw new Error(error.message);
	viewAs.target = target;
	try {
		sessionStorage.setItem(KEY, JSON.stringify(target));
	} catch {
		/* private mode: viewing still works for this page load */
	}
	const row = (data as { library_holds: boolean; loan_days: number }[])[0];
	return { library_holds: !!row?.library_holds, loan_days: Number(row?.loan_days) || 21 };
}

export function stopViewAs(): void {
	viewAs.target = null;
	try {
		sessionStorage.removeItem(KEY);
	} catch {
		/* nothing stored */
	}
}

/** A read of one of the app's tables, or the admin's read-only copy while viewing. */
export function readFrom(
	table: 'books' | 'logs' | 'daily_progress' | 'challenges' | 'challenge_prompts'
) {
	const t = viewAs.target;
	if (!t) return db().from(table).select('*');
	const fn = table === 'daily_progress' ? 'admin_view_progress' : `admin_view_${table}`;
	return db().rpc(fn, { p_user: t.userId }).select('*');
}
