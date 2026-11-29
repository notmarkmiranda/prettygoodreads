<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import type { Book } from '#lib/data.ts';
	import { holdLabel, sortUpNext } from '#lib/holds.ts';
	import { localToday } from '#lib/progress.ts';

	let { books }: { books: Book[] } = $props();

	const today = localToday();
	const sorted = $derived(sortUpNext(books));
</script>

<section class="shelf" aria-labelledby="up-next-heading">
	<div class="heading">
		<h2 id="up-next-heading">Up next</h2>
		<a class="add" href="/add?to=up-next">+ Add</a>
	</div>

	{#if sorted.length === 0}
		<p class="muted empty">
			Nothing queued. Add books you want to read or have on hold at the library.
		</p>
	{:else}
		<ul>
			{#each sorted as book (book.id)}
				<li class:ready={book.hold_status === 'ready'}>
					<a class="main" href={`/book/${book.id}`}>
						{#if book.cover_url}
							<img class="cover" src={book.cover_url} alt="" loading="lazy" />
						{:else}
							<span class="cover" aria-hidden="true"></span>
						{/if}
						<span class="info">
							<strong>{book.title}</strong>
							{#if book.author}<span class="muted">{book.author}</span>{/if}
							<span class="status">{holdLabel(book, today)}</span>
						</span>
					</a>
					<Button
						href={`/book/${book.id}/start`}
						size="sm"
						variant={book.hold_status === 'ready' ? 'primary' : 'secondary'}
						label="Start"
					/>
				</li>
			{/each}
		</ul>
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
	li {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--cinder-border-faint);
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
