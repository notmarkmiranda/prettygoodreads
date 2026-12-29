<script lang="ts">
	// "Your 2026 in Pages is ready": a link to the year's recap, for Home.
	let {
		year,
		since = null,
		ondismiss
	}: {
		year: number;
		/** "Since your recap: 2 more books finished", if any. */
		since?: string | null;
		ondismiss?: () => void;
	} = $props();
</script>

<div class="year-ready" role="status">
	<a href={`/year/${year}`}>
		<span class="title">Your {year} in Pages is ready</span>
		<span class="sub">Your reading year, one card at a time →</span>
		{#if since}<span class="sub">{since}</span>{/if}
	</a>
	{#if ondismiss}
		<button type="button" class="dismiss" aria-label="Hide" onclick={ondismiss}>×</button>
	{/if}
</div>

<style>
	.year-ready {
		margin-top: 2rem;
		display: flex;
		align-items: stretch;
		border: 1px solid var(--cinder-accent-border);
		border-left: 0.35rem solid var(--cinder-accent-solid);
		border-radius: 0.6rem;
		background: var(--cinder-accent-background);
	}
	a {
		flex: 1;
		display: grid;
		gap: 0.15rem;
		padding: 0.75rem 1rem;
		color: inherit;
		text-decoration: none;
	}
	.title {
		font-weight: 800;
		color: var(--cinder-accent-text);
	}
	.sub {
		font-size: 0.9rem;
		color: var(--cinder-text-muted);
	}
	.dismiss {
		border: 0;
		background: none;
		color: var(--cinder-text-muted);
		font-size: 1.4rem;
		padding: 0 0.9rem;
		cursor: pointer;
	}
</style>
