import { describe, expect, it } from 'vitest';
import { shareOrigin } from './config.ts';

describe('shareOrigin', () => {
	it('shares goodpages.app from any deployed address', () => {
		expect(shareOrigin('prettygoodreads.vercel.app', 'https://prettygoodreads.vercel.app')).toBe(
			'https://goodpages.app'
		);
		expect(shareOrigin('goodpages.app', 'https://goodpages.app')).toBe('https://goodpages.app');
	});
	it('keeps the local address while developing', () => {
		expect(shareOrigin('localhost', 'http://localhost:5173')).toBe('http://localhost:5173');
	});
});
