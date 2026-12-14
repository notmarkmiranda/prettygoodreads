<script lang="ts">
	import { RATINGS, type Rating } from '#lib/ratings.ts';

	// 👍 / 😐 / 👎 for one of your books. Tap the chosen one again to clear it.
	let {
		value,
		onchange,
		compact = false,
		disabled = false
	}: {
		value: Rating | null;
		onchange: (r: Rating | null) => void;
		/** Emoji only, for tight rows. */
		compact?: boolean;
		disabled?: boolean;
	} = $props();
</script>

<div class="picker" class:compact role="group" aria-label="Your rating">
	{#each RATINGS as r (r.value)}
		<button
			type="button"
			class:on={value === r.value}
			aria-pressed={value === r.value}
			aria-label={r.label}
			title={r.label}
			{disabled}
			onclick={() => onchange(value === r.value ? null : r.value)}
		>
			<span aria-hidden="true">{r.emoji}</span>
			{#if !compact}<span class="text">{r.label}</span>{/if}
		</button>
	{/each}
</div>

<style>
	.picker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	button {
		display: inline-flex;
		gap: 0.375rem;
		align-items: center;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--cinder-text-sm);
		cursor: pointer;
	}
	.compact {
		flex-wrap: nowrap;
		gap: 0.375rem;
	}
	.compact button {
		padding: 0.25rem 0.5rem;
	}
	button.on {
		border-color: var(--cinder-accent-solid);
		background: var(--cinder-accent-background);
		font-weight: 600;
	}
	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.compact .text {
		display: none;
	}
</style>
