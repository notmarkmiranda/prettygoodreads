/**
 * A short "… · Undo" message after an action (saving a log, moving a book).
 * The caller supplies how to undo it; pages watching `undo.version` reload.
 */
export const UNDO_MS = 8000;

interface Pending {
	message: string;
	run: () => Promise<unknown>;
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

export function offerUndo(message: string, run: () => Promise<unknown>) {
	clearTimeout(timer);
	undo.pending = { message, run };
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
		await p.run();
		undo.pending = null;
		undo.version++;
	} catch (e) {
		undo.error = `Couldn't undo: ${(e as Error).message}`;
		timer = setTimeout(dismissUndo, UNDO_MS);
	} finally {
		undo.busy = false;
	}
}
