import { describe, expect, it } from 'vitest';
import { safeToReload } from './appUpdate';

// A stand-in for document: what's focused and which selectors match.
function fakeDoc(opts: { focused?: string; editable?: boolean; present?: string[] } = {}) {
	const focused = opts.focused
		? {
				matches: (sel: string) => sel.split(',').some((s) => s.trim() === opts.focused),
				isContentEditable: !!opts.editable
			}
		: { matches: () => false, isContentEditable: !!opts.editable };
	return {
		activeElement: focused,
		querySelector: (sel: string) => ((opts.present ?? []).includes(sel) ? {} : null)
	} as unknown as Document;
}

describe('safeToReload', () => {
	it('reloads when nothing is in progress', () => {
		expect(safeToReload(fakeDoc())).toBe(true);
	});
	it('waits while typing in a field', () => {
		expect(safeToReload(fakeDoc({ focused: 'input' }))).toBe(false);
		expect(safeToReload(fakeDoc({ focused: 'textarea' }))).toBe(false);
		expect(safeToReload(fakeDoc({ editable: true }))).toBe(false);
	});
	it('waits while a form or dialog is open, even if nothing is focused', () => {
		expect(safeToReload(fakeDoc({ present: ['form'] }))).toBe(false);
		expect(safeToReload(fakeDoc({ present: ['.cinder-modal'] }))).toBe(false);
	});
});
