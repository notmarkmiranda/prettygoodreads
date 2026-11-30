<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from '@lostgradient/cinder/button';
	import type { Book } from '#lib/data.ts';
	import { holdLabel } from '#lib/holds.ts';
	import { localToday } from '#lib/progress.ts';
	import { settings } from '#lib/settings.svelte.ts';

	interface Props {
		book: Book;
		/** Position in your numbered order; omitted for pinned ready holds. */
		number?: number;
		highlight?: boolean;
		/** Replaces the Start button (e.g. reorder arrows). */
		actions?: Snippet;
	}

	let { book, number, highlight = false, actions }: Props = $props();
	const ready = $derived(settings.library_holds && book.hold_status === 'ready');
</script>

<li class="row" class:ready class:highlight data-book={book.id}>
	{#if number !== undefined}<span class="num" aria-label={`Number ${number}`}>{number}</span>{/if}
	<a class="main" href={`/book/${book.id}`}>
		{#if book.cover_url}
			<img class="cover" src={book.cover_url} alt="" loading="lazy" />
		{:else}
			<span class="cover" aria-hidden="true"></span>
		{/if}
		<span class="info">
			<strong>{book.title}</strong>
			{#if book.author}<span class="muted">{book.author}</span>{/if}
			<span class="status">{holdLabel(book, localToday(), settings.library_holds)}</span>
		</span>
	</a>
	{#if actions}
		{@render actions()}
	{:else}
		<span class="write-only">
			<Button
				href={`/book/${book.id}/start`}
				size="sm"
				variant={ready ? 'primary' : 'secondary'}
				label="Start"
			/>
		</span>
	{/if}
</li>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--cinder-border-faint);
		transition: background 0.6s;
	}
	.row.highlight {
		background: var(--cinder-accent-background);
	}
	.num {
		width: 1.5rem;
		text-align: center;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: var(--cinder-text-muted);
		flex: none;
	}
	.main {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		flex: 1;
		min-width: 0;
		color: inherit;
		text-decoration: none;
	}
	.main .cover {
		width: 2.5rem;
	}
	.info {
		display: grid;
		gap: 0.125rem;
		min-width: 0;
	}
	.info strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.status {
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
	}
	.ready .status {
		color: var(--cinder-status-success-text);
		font-weight: 600;
	}
</style>
