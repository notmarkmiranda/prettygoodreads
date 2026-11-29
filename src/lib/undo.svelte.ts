/**
 * "Logged 21% · Undo" after saving a log, from the home card or the log page.
 * Undo deletes that one log; the auto-finish trigger reopens the book if needed.
 */
import { deleteLog } from './data.ts';

export const UNDO_MS = 8000;

interface Pending {
	logId: string;
	message: string;
}

export const undo = $state<{
	pending: Pending | null;
	busy: boolean;
	error: string;
	version: number;
}>({
	pending: null,
	busy: false,
	error: '',
	// Bumped after a successful undo so pages showing the data reload it.
	version: 0
});

let timer: ReturnType<typeof setTimeout> | undefined;

export function offerUndo(logId: string, message: string) {
	clearTimeout(timer);
	undo.pending = { logId, message };
	undo.error = '';
	timer = setTimeout(dismissUndo, UNDO_MS);
}

export function dismissUndo() {
	clearTimeout(timer);
	undo.pending = null;
	undo.error = '';
}

export async function runUndo() {
	const p = undo.pending;
	if (!p || undo.busy) return;
	clearTimeout(timer);
	undo.busy = true;
	try {
		await deleteLog(p.logId);
		undo.pending = null;
		undo.version++;
	} catch (e) {
		undo.error = `Couldn't undo: ${(e as Error).message}`;
		timer = setTimeout(dismissUndo, UNDO_MS);
	} finally {
		undo.busy = false;
	}
}
