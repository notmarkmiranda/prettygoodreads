import { describe, expect, it } from 'vitest';
import { WHATS_NEW } from './whatsNew.ts';

describe("what's new", () => {
	it('is newest first, with real dates and no empty entries', () => {
		const dates = WHATS_NEW.map((e) => e.date);
		expect([...dates].sort().reverse()).toEqual(dates);
		for (const e of WHATS_NEW) {
			expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			expect(e.title.trim()).not.toBe('');
			expect(e.items.length).toBeGreaterThan(0);
		}
	});

	it('never calls Year in Pages "Wrapped"', () => {
		expect(JSON.stringify(WHATS_NEW)).not.toMatch(/wrapped/i);
	});
});
