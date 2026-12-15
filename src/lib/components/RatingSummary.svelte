<script lang="ts">
	import { RATINGS, totalRatings, type RatingCounts } from '#lib/ratings.ts';

	// Everyone's ratings of a book: "😀 4 · 😐 1 · ☹️ 0". Nothing when unrated.
	let {
		counts,
		label = false,
		compact = false
	}: {
		counts: RatingCounts | null | undefined;
		label?: boolean;
		/** Only the ratings someone gave, no zeros: "😀 2 · ☹️ 1". */
		compact?: boolean;
	} = $props();
	const shown = $derived(counts ? RATINGS.filter((r) => !compact || counts[r.value] > 0) : []);
	const total = $derived(totalRatings(counts));
</script>

{#if counts && total > 0}
	<span
		class="summary"
		title={`${total} ${total === 1 ? 'reader' : 'readers'}`}
		aria-label={`Readers' ratings: ${RATINGS.map((r) => `${counts[r.value]} ${r.label.toLowerCase()}`).join(', ')}`}
	>
		{#if label}<span class="lead">Readers</span>{/if}
		{#each shown as r, i (r.value)}
			{#if i > 0}<span class="sep" aria-hidden="true">·</span>{/if}
			<span aria-hidden="true">{r.emoji} {counts[r.value]}</span>
		{/each}
	</span>
{/if}

<style>
	.summary {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		align-items: baseline;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-sm);
	}
	.lead {
		color: var(--cinder-text-default);
		font-weight: 600;
	}
	.sep {
		opacity: 0.6;
	}
</style>
