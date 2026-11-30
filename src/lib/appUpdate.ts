/**
 * Picking up new versions without a manual double reload.
 *
 * The service worker caches the app. A new deploy is downloaded in the
 * background and, because it skips waiting, takes over at once
 * (`controllerchange`), but the open page still runs the old code until it
 * reloads. So: check for updates when the app comes back on screen (and
 * hourly), and when a new version has taken over, reload as soon as it's
 * safe: nobody typing and no form open, so nothing in progress is lost.
 */

/** No text field is focused and no form is open on screen. */
export function safeToReload(doc: Document = document): boolean {
	const el = doc.activeElement as HTMLElement | null;
	const typing = !!el && (el.matches('input, textarea, select') || el.isContentEditable === true);
	return !typing && !doc.querySelector('form') && !doc.querySelector('.cinder-modal');
}

let started = false;

export function startAppUpdates(): void {
	if (started || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
	started = true;
	const sw = navigator.serviceWorker;

	// Look for a new deploy when the app returns to the screen, and hourly.
	const check = () =>
		sw
			.getRegistration()
			.then((reg) => reg?.update())
			.catch(() => {});
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') check();
	});
	setInterval(check, 60 * 60 * 1000);

	// A first install also fires controllerchange; only a replacement is an update.
	let hadController = !!sw.controller;
	let pending = false;
	sw.addEventListener('controllerchange', () => {
		if (!hadController) {
			hadController = true;
			return;
		}
		if (pending) return;
		pending = true;
		const tryReload = () => {
			if (safeToReload()) location.reload();
			else setTimeout(tryReload, 2000);
		};
		tryReload();
	});
}
