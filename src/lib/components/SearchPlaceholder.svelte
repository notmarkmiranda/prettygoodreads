<script lang="ts">
	// Stand-in rows while a book search runs: the shape of the results to come
	// (a cover and two lines), so the wait reads as "loading", not an empty page.
	let { rows = 3, label = 'Searching…' }: { rows?: number; label?: string } = $props();
</script>

<div class="placeholder" role="status" aria-live="polite">
	<p class="label">{label}</p>
	<ul aria-hidden="true">
		{#each Array.from({ length: rows }, (_, i) => i) as i (i)}
			<li>
				<span class="cover shimmer"></span>
				<span class="lines">
					<span class="line shimmer" style:width={`${70 - i * 12}%`}></span>
					<span class="line short shimmer"></span>
				</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	.placeholder {
		margin: 1rem 0;
	}
	.label {
		margin: 0 0 0.5rem;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-sm);
	}
	ul {
		display: grid;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		padding: 0.5rem;
	}
	.lines {
		display: grid;
		gap: 0.5rem;
		flex: 1;
	}
	.line {
		height: 0.8rem;
		border-radius: 0.25rem;
	}
	.line.short {
		width: 35%;
	}
	.shimmer {
		/* Visible on both the light and dark page background. */
		background: color-mix(in oklch, var(--cinder-text-muted) 16%, transparent);
		animation: pulse 1.4s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.45;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.shimmer {
			animation: none;
		}
	}
</style>
