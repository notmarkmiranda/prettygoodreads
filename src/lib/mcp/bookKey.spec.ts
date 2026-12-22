import { describe, expect, it } from 'vitest';
import { bookKey } from './bookKey.ts';

describe('bookKey (same as reading.book_key)', () => {
	it('drops series and subtitle, keeps the last name', () => {
		expect(bookKey('Piranesi (Piranesi #1)', 'Susanna Clarke')).toBe('piranesi|clarke');
		expect(bookKey('Sapiens: A Brief History of Humankind', 'Yuval Noah Harari')).toBe(
			'sapiens|harari'
		);
	});

	it('reads "Last, First" authors', () => {
		expect(bookKey('Piranesi', 'Clarke, Susanna')).toBe('piranesi|clarke');
	});

	it('keeps letters and digits only, lowercased, including accented letters', () => {
		expect(bookKey("Ender's Game", 'Orson Scott Card')).toBe('endersgame|card');
		expect(bookKey('1984', 'George Orwell ')).toBe('1984|orwell');
		expect(bookKey('Cien años de soledad', 'Gabriel García Márquez')).toBe(
			'cienañosdesoledad|márquez'
		);
		expect(bookKey('Jonathan Strange & Mr Norrell', 'Susanna Clarke')).toBe(
			'jonathanstrangemrnorrell|clarke'
		);
	});

	it('handles missing parts like the database', () => {
		expect(bookKey('Piranesi', null)).toBe('piranesi|');
		expect(bookKey(null, 'Clarke')).toBe('|clarke');
		expect(bookKey('', '')).toBeNull();
		expect(bookKey(null, null)).toBeNull();
		expect(bookKey('(Series #1)', '')).toBeNull();
	});

	it('cuts at the first colon or parenthesis, across lines', () => {
		expect(bookKey('Title\n: sub\nmore', 'A B')).toBe('title|b');
	});
});
