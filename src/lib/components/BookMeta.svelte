<script lang="ts">
	import type { Book } from '#lib/data.ts';

	// Tags (each opens the Library filtered to it) and who recommended the book.
	let { book }: { book: Pick<Book, 'tags' | 'referred_by'> } = $props();
</script>

{#if book.tags.length || book.referred_by}
	<div class="meta">
		{#if book.tags.length}
			<ul class="tags" aria-label="Tags">
				{#each book.tags as t (t)}
					<li><a href={`/library?tag=${encodeURIComponent(t)}`}>{t}</a></li>
				{/each}
			</ul>
		{/if}
		{#if book.referred_by}
			<p class="muted">
				Recommended by
				<a class="by" href={`/library?by=${encodeURIComponent(book.referred_by)}`}>
					<strong>{book.referred_by}</strong>
				</a>
			</p>
		{/if}
	</div>
{/if}

<style>
	.meta {
		display: grid;
		gap: 0.5rem;
		margin: 0.25rem 0 1rem;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tags a {
		display: inline-block;
		padding: 0.125rem 0.625rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		color: inherit;
		font-size: var(--cinder-text-sm);
		text-decoration: none;
	}
	.by {
		color: inherit;
	}
	p {
		margin: 0;
		font-size: var(--cinder-text-sm);
	}
</style>
