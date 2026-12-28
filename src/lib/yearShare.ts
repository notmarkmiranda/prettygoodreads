/**
 * Saving and sharing a Year in Pages card as a picture, all in the browser.
 *
 * Covers come from other sites (Open Library, Google Books). One whose site
 * doesn't allow cross-origin reads would taint the canvas, so each cover is
 * fetched first: the ones that load are handed to the renderer as blobs, and
 * the card shows the book's title in place of any that don't.
 */
import type { CardId } from './contracts/yearFacts.ts';

/** "good-pages-2026-favorite.png". */
export function shareFileName(year: number, card: CardId): string {
	return `good-pages-${year}-${card.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}.png`;
}

type ShareNavigator = Pick<Navigator, 'share' | 'canShare'>;

/** Share sheet when the browser can share files (most phones), else a download. */
export function shareMethod(
	nav: Partial<ShareNavigator> | undefined,
	file: File
): 'share' | 'download' {
	if (!nav?.share || !nav.canShare) return 'download';
	try {
		return nav.canShare({ files: [file] }) ? 'share' : 'download';
	} catch {
		return 'download';
	}
}

/**
 * Fetch covers with CORS. Returns the ones that loaded as blobs; a missing
 * entry means the cover can't be drawn into a picture (blocked, offline, or
 * slow), so the card shows its title instead.
 */
export async function fetchCovers(
	urls: (string | null | undefined)[],
	fetcher: typeof fetch = fetch,
	timeoutMs = 6000
): Promise<Map<string, Blob>> {
	const unique = [...new Set(urls.filter((u): u is string => !!u))];
	const out = new Map<string, Blob>();
	await Promise.all(
		unique.map(async (url) => {
			try {
				const res = await fetcher(url, {
					mode: 'cors',
					credentials: 'omit',
					signal: AbortSignal.timeout(timeoutMs)
				});
				if (!res.ok) return;
				const blob = await res.blob();
				if (blob.type.startsWith('image/') && blob.size > 0) out.set(url, blob);
			} catch {
				/* blocked or failed: drawn as its title */
			}
		})
	);
	return out;
}

/** Render a card element to a PNG blob, using pre-fetched covers only. */
export async function cardToPng(node: HTMLElement, covers: Map<string, Blob>): Promise<Blob> {
	const { toBlob } = await import('html-to-image');
	const style = getComputedStyle(node);
	const blob = await toBlob(node, {
		pixelRatio: 2,
		backgroundColor: style.backgroundColor,
		// Controls (close, share, progress) aren't part of the picture.
		filter: (el) => !(el instanceof HTMLElement && el.dataset.noExport !== undefined),
		resources: {
			// Covers come from the CORS fetch above; anything else not drawable is left out.
			resolve: ({ url }) => covers.get(url)
		}
	});
	if (!blob) throw new Error('Couldn’t make the picture.');
	return blob;
}

/**
 * Open the share sheet, or download the file where sharing files isn't
 * supported. True when it was shared or downloaded, false when the sheet was closed.
 */
export async function shareOrDownload(blob: Blob, name: string, title: string): Promise<boolean> {
	const file = new File([blob], name, { type: 'image/png' });
	if (shareMethod(navigator, file) === 'share') {
		try {
			await navigator.share({ files: [file], title });
			return true;
		} catch (e) {
			// Closing the share sheet isn't an error (and isn't a share).
			if ((e as Error).name === 'AbortError') return false;
			// Not allowed (e.g. no user gesture left): fall back to a download.
		}
	}
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = name;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
	return true;
}
