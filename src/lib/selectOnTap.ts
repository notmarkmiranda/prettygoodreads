/**
 * Svelte action: tapping or tabbing into a text box inside `node` selects its
 * value, so typing replaces it while + / − still step from it. The mouseup
 * that ends the tap would normally clear the selection, so it's kept once.
 */
export function selectOnTap(node: HTMLElement) {
	let fresh = false;
	const isText = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement;
	const onFocus = (e: FocusEvent) => {
		if (!isText(e.target)) return;
		fresh = true;
		e.target.select();
	};
	const onUp = (e: Event) => {
		if (!fresh || !isText(e.target)) return;
		fresh = false;
		e.preventDefault();
		e.target.select();
	};
	node.addEventListener('focusin', onFocus);
	node.addEventListener('mouseup', onUp);
	node.addEventListener('touchend', onUp);
	return {
		destroy() {
			node.removeEventListener('focusin', onFocus);
			node.removeEventListener('mouseup', onUp);
			node.removeEventListener('touchend', onUp);
		}
	};
}
