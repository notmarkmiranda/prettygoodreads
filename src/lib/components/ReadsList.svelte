<script lang="ts">
	import type { Book } from '#lib/data.ts';
	import { formatDate } from '#lib/format.ts';

	// "Read 2 times": each read of the book, linking to the others.
	let { book, reads }: { book: Book; reads: Book[] } = $props();

	const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);
	const label = (b: Book) =>
		b.status === 'finished'
			? `finished ${formatDate(b.finished_on)}`
			: b.status === 'reading'
				? `reading since ${formatDate(b.started_on)}`
				: b.status === 'up_next'
					? 'on Up next'
					: "didn't finish";
</script>

{#if reads.length > 1}
	<details class="reads">
		<summary>
			Read {reads.length} times · this is the {ordinal(
				reads.findIndex((r) => r.id === book.id) + 1
			)} read
		</summary>
		<ol>
			{#each reads as r, i (r.id)}
				<li>
					{#if r.id === book.id}
						<strong>{ordinal(i + 1)} read</strong> · {label(r)}
					{:else}
						<a href={`/book/${r.id}`}>{ordinal(i + 1)} read</a> · {label(r)}
					{/if}
				</li>
			{/each}
		</ol>
	</details>
{/if}

<style>
	.reads {
		margin: 0 0 1rem;
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
	}
	summary {
		cursor: pointer;
	}
	ol {
		margin: 0.5rem 0 0;
		padding-left: 1.25rem;
	}
	a {
		color: inherit;
	}
</style>
