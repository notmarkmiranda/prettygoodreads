import { describe, expect, it } from 'vitest';
import { timeAgo } from './format';

describe('timeAgo', () => {
	const now = new Date('2026-12-02T12:00:00Z');
	it('reads naturally for recent times', () => {
		expect(timeAgo('2026-12-02T11:59:40Z', now)).toBe('just now');
		expect(timeAgo('2026-12-02T11:55:00Z', now)).toBe('5 min ago');
		expect(timeAgo('2026-12-02T09:00:00Z', now)).toBe('3 hr ago');
		expect(timeAgo('2026-12-01T09:00:00Z', now)).toBe('1 day ago');
		expect(timeAgo('2026-11-28T12:00:00Z', now)).toBe('4 days ago');
	});
	it('falls back to a date after a week, and "never" without a time', () => {
		expect(timeAgo('2026-11-01T10:00:00Z', now)).toMatch(/Nov 1/);
		expect(timeAgo(null, now)).toBe('never');
	});
});
