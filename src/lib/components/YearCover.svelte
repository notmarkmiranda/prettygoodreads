<script lang="ts">
	// A cover on a Year in Pages card. Shows the title instead when there's no
	// cover, it fails to load, or (while saving a picture) it can't be drawn.
	import type { FactBook } from '#lib/contracts/yearFacts.ts';

	let {
		book,
		drawable = null,
		size = 'md'
	}: {
		book: FactBook;
		/** While saving a picture: covers that can be drawn. Null: show every cover. */
		drawable?: Map<string, Blob> | null;
		size?: 'md' | 'lg';
	} = $props();

	let failed = $state(false);
	const show = $derived(
		!!book.coverUrl && !failed && (drawable === null || drawable.has(book.coverUrl))
	);
</script>

<div class="cover {size}">
	{#if show}
		<img src={book.coverUrl} alt={book.title} loading="lazy" onerror={() => (failed = true)} />
	{:else}
		<span class="title-tile">{book.title}</span>
	{/if}
</div>

<style>
	.cover {
		aspect-ratio: 2 / 3;
		border-radius: 0.35rem;
		overflow: hidden;
		background: var(--cinder-surface-inset);
		border: 1px solid var(--cinder-border-faint);
		display: grid;
	}
	.cover.lg {
		width: min(11rem, 42cqi);
		box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.18);
	}
	.cover.md {
		width: 100%;
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.title-tile {
		display: grid;
		place-items: center;
		padding: 0.4rem;
		text-align: center;
		font-weight: 700;
		line-height: 1.15;
		color: var(--cinder-text-default);
		overflow: hidden;
		overflow-wrap: break-word;
		hyphens: auto;
	}
	.lg .title-tile {
		font-size: 1.1rem;
		padding: 0.9rem;
	}
	.md .title-tile {
		font-size: 0.6rem;
	}
</style>
