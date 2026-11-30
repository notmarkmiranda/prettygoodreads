import { describe, expect, it } from 'vitest';
import { isbn10To13, parseIsbn } from './isbn';

describe('parseIsbn', () => {
	it('turns an ISBN-10 into the ISBN-13 for the same edition', () => {
		expect(isbn10To13('0306406152')).toBe('9780306406157');
		expect(parseIsbn('0-306-40615-2')).toBe('9780306406157');
	});
	it('accepts an ISBN-13 with dashes, spaces or an ISBN prefix', () => {
		expect(parseIsbn('978-0-306-40615-7')).toBe('9780306406157');
		expect(parseIsbn(' ISBN: 978 0306406157 ')).toBe('9780306406157');
		expect(parseIsbn('ISBN-13: 9780306406157')).toBe('9780306406157');
	});
	it('handles an X check digit', () => {
		expect(parseIsbn('080442957X')).toBe('9780804429573');
		expect(parseIsbn('080442957x')).toBe('9780804429573');
	});
	it('rejects a wrong check digit, so a typo searches by text instead', () => {
		expect(parseIsbn('0306406153')).toBeNull();
		expect(parseIsbn('9780306406158')).toBeNull();
	});
	it('ignores titles and other numbers', () => {
		expect(parseIsbn('1984')).toBeNull();
		expect(parseIsbn('Situated Duckworth')).toBeNull();
		expect(parseIsbn('1234567890123')).toBeNull();
	});
});
