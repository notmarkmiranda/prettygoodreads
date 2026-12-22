import { describe, expect, it, vi } from 'vitest';
import { fetchCovers, shareFileName, shareMethod } from './yearShare.ts';

describe('shareFileName', () => {
	it('names the file by year and card', () => {
		expect(shareFileName(2026, 'favorite')).toBe('good-pages-2026-favorite.png');
		expect(shareFileName(2026, 'topAuthorOrTag')).toBe('good-pages-2026-top-author-or-tag.png');
	});
});

describe('shareMethod', () => {
	const file = new File(['x'], 'a.png', { type: 'image/png' });
	it('shares where files can be shared', () => {
		expect(shareMethod({ share: async () => {}, canShare: () => true }, file)).toBe('share');
	});
	it('downloads otherwise', () => {
		expect(shareMethod(undefined, file)).toBe('download');
		expect(shareMethod({}, file)).toBe('download');
		expect(shareMethod({ share: async () => {} }, file)).toBe('download');
		expect(shareMethod({ share: async () => {}, canShare: () => false }, file)).toBe('download');
		expect(
			shareMethod(
				{
					share: async () => {},
					canShare: () => {
						throw new TypeError('no');
					}
				},
				file
			)
		).toBe('download');
	});
});

describe('fetchCovers', () => {
	it('keeps covers that load as images and drops blocked or broken ones', async () => {
		const fetcher = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
			const u = String(url);
			if (u.includes('blocked')) throw new TypeError('Failed to fetch');
			if (u.includes('404')) return new Response('', { status: 404 });
			if (u.includes('html'))
				return new Response('<p>', { headers: { 'content-type': 'text/html' } });
			return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }));
		});
		const got = await fetchCovers(
			[
				'https://a/ok.jpg',
				'https://a/ok.jpg',
				'https://b/blocked.jpg',
				'https://a/404.jpg',
				'https://a/html',
				null
			],
			fetcher as typeof fetch
		);
		expect([...got.keys()]).toEqual(['https://a/ok.jpg']);
		expect(fetcher).toHaveBeenCalledTimes(4);
		expect(fetcher.mock.calls[0][1]).toMatchObject({ mode: 'cors', credentials: 'omit' });
	});
});
