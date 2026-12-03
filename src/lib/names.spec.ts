import { describe, expect, it } from 'vitest';
import { cleanName, nameFromEmail } from './names';

describe('names', () => {
	it('suggests a name from an email', () => {
		expect(nameFromEmail('tyler.merry@example.com')).toBe('Tyler Merry');
		expect(nameFromEmail('markmiranda+books@sent.com')).toBe('Markmiranda');
		expect(nameFromEmail('jane_doe42@x.io')).toBe('Jane Doe');
		expect(nameFromEmail(null)).toBe('');
	});
	it('cleans a typed name, blank as null', () => {
		expect(cleanName('  Mark   M ')).toBe('Mark M');
		expect(cleanName('   ')).toBeNull();
	});
});
