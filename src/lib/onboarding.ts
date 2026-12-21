/**
 * The first-run welcome only shows once per browser. The flag lives in
 * localStorage (no database change); an in-memory copy covers browsers that
 * block storage, so skipping the welcome never loops back to it.
 */
const KEY = 'gp-welcome-done';
let doneThisVisit = false;

export function welcomeDone(): boolean {
	if (doneThisVisit) return true;
	try {
		return localStorage.getItem(KEY) === '1';
	} catch {
		return false;
	}
}

export function markWelcomeDone(): void {
	doneThisVisit = true;
	try {
		localStorage.setItem(KEY, '1');
	} catch {
		/* storage blocked: the in-memory flag still holds for this visit */
	}
}
