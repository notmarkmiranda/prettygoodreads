<script lang="ts">
	import { listTags, updateBook, type Book } from '#lib/data.ts';
	import { suggestFor } from '#lib/subjects.ts';
	import { normalizeTags } from '#lib/tags.ts';

	// After Find cover / Fill in details: tags suggested from the matched book's
	// subjects. Tapping one adds it to this book; nothing is added on its own.
	let {
		book,
		source,
		onadded
	}: {
		book: Book;
		source: { subjects?: string[]; categories?: string[] } | null;
		onadded?: () => void | Promise<void>;
	} = $props();

	let known = $state<string[]>([]);
	let busy = $state(false);
	listTags()
		.then((t) => (known = t))
		.catch(() => (known = []));

	const suggested = $derived(suggestFor(source, known, book.tags));

	async function add(tag: string) {
		busy = true;
		try {
			await updateBook(book.id, { tags: normalizeTags([...book.tags, tag]) });
			await onadded?.();
		} finally {
			busy = false;
		}
	}
</script>

{#if suggested.length}
	<div class="suggest write-only" aria-label="Suggested tags">
		<span class="from">Suggested tags</span>
		{#each suggested as t (t)}
			<button type="button" class="chip" disabled={busy} onclick={() => add(t)}>+ {t}</button>
		{/each}
	</div>
{/if}

<style>
	.suggest {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0 0 1rem;
	}
	.from {
		align-self: center;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-xs);
	}
	.chip {
		padding: 0.25rem 0.625rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--cinder-text-sm);
		cursor: pointer;
	}
</style>
