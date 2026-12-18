/**
 * Svelte action for a wrapping row of filter chips: while `collapsed`, show only
 * the chips that fit on the first line, with the `.more` button ("All 18 tags")
 * at the end of that line. A pressed (selected) chip is never hidden. When
 * everything fits, the `.more` button is hidden too. Re-fits on resize and
 * whenever the parameter changes (pass a key that changes with the chips).
 */
export function oneRow(node: HTMLElement, param: { collapsed: boolean; key?: unknown }) {
	let current = param;

	const fit = () => {
		const chips = [...node.querySelectorAll<HTMLElement>('.chip:not(.more)')];
		const more = node.querySelector<HTMLElement>('.more');
		for (const c of chips) c.hidden = false;
		if (more) more.hidden = !current.collapsed;
		if (!current.collapsed || !chips.length) {
			if (more) more.hidden = false;
			return;
		}
		const top = chips[0].offsetTop;
		const onFirstLine = (el: HTMLElement) => el.offsetTop === top;
		if (!more || chips.every(onFirstLine)) {
			if (more) more.hidden = true;
			return;
		}
		more.hidden = false;
		// Hide from the end (keeping a pressed chip) until the button joins line 1.
		for (let i = chips.length - 1; i >= 0 && !onFirstLine(more); i--) {
			if (chips[i].getAttribute('aria-pressed') !== 'true') chips[i].hidden = true;
		}
		// Anything still past line 1 (e.g. a pressed chip pushed down) hides too,
		// unless it's pressed; then it's moved up by hiding chips before it.
		for (const c of chips)
			if (!c.hidden && !onFirstLine(c) && c.getAttribute('aria-pressed') !== 'true')
				c.hidden = true;
		for (let i = chips.length - 1; i >= 0 && !chips.every((c) => c.hidden || onFirstLine(c)); i--) {
			if (!chips[i].hidden && chips[i].getAttribute('aria-pressed') !== 'true')
				chips[i].hidden = true;
		}
	};

	// Only a change of width can change what fits (hiding chips changes the height).
	let width = -1;
	const observer = new ResizeObserver(() => {
		if (node.clientWidth === width) return;
		width = node.clientWidth;
		fit();
	});
	observer.observe(node);
	queueMicrotask(fit);

	return {
		update(next: { collapsed: boolean; key?: unknown }) {
			current = next;
			queueMicrotask(fit);
		},
		destroy() {
			observer.disconnect();
		}
	};
}
