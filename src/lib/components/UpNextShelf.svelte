<script lang="ts">
	import type { Book } from '#lib/data.ts';
	import { arrangeUpNext } from '#lib/holds.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import UpNextRow from './UpNextRow.svelte';

	// Home preview: pinned ready holds, then the top of your priority order.
	const PREVIEW = 5;
	let { books }: { books: Book[] } = $props();

	const arranged = $derived(arrangeUpNext(books, settings.library_holds));
	const shown = $derived(arranged.queue.slice(0, PREVIEW));
	const hidden = $derived(arranged.queue.length - shown.length);
</script>

<section class="shelf" aria-labelledby="up-next-heading">
	<div class="heading">
		<h2 id="up-next-heading"><a href="/up-next">Up next</a></h2>
		<a class="add write-only" href="/add?to=up-next">+ Add</a>
	</div>

	{#if books.length === 0}
		<p class="muted empty">
			Nothing queued. Add books you want to read{settings.library_holds
				? ' or have on hold at the library'
				: ''}.
		</p>
	{:else}
		{#if arranged.ready.length}
			<p class="group">Ready to borrow</p>
			<ul>
				{#each arranged.ready as book (book.id)}
					<UpNextRow {book} />
				{/each}
			</ul>
		{/if}
		{#if shown.length}
			{#if arranged.ready.length}<p class="group">Your order</p>{/if}
			<ul>
				{#each shown as book, i (book.id)}
					<UpNextRow {book} number={i + 1} />
				{/each}
			</ul>
		{/if}
		<a class="see-all" href="/up-next">
			{hidden > 0 ? `See all ${books.length} · reorder` : 'Reorder or find a book'} →
		</a>
	{/if}
</section>

<style>
	.shelf {
		margin-top: 2rem;
	}
	.heading {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		margin-bottom: 0.5rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	h2 a {
		color: inherit;
		text-decoration: none;
	}
	.add {
		color: var(--cinder-accent-text);
		font-weight: 600;
		text-decoration: none;
		padding: 0.5rem 0;
	}
	.empty {
		margin: 0;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.group {
		margin: 0.75rem 0 0;
		font-size: var(--cinder-text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--cinder-text-muted);
	}
	.see-all {
		display: block;
		padding: 0.75rem 0;
		color: var(--cinder-accent-text);
		font-weight: 600;
		text-decoration: none;
	}
</style>
