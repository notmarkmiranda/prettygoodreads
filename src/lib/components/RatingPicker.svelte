<script lang="ts">
	import { RATINGS, type Rating } from '#lib/ratings.ts';

	// 👎 / 😐 / 👍 for one of your books. Tap the chosen one again to clear it.
	// `stacked`: the three circles overlap like a stack (your rating on top) and
	// fan out when tapped; picking one saves it and stacks them again.
	let {
		value,
		onchange,
		stacked = false,
		disabled = false
	}: {
		value: Rating | null;
		onchange: (r: Rating | null) => void;
		/** Compact stack for tight rows. */
		stacked?: boolean;
		disabled?: boolean;
	} = $props();

	let open = $state(false);
	let root = $state<HTMLElement | null>(null);
	const expanded = $derived(!stacked || open);
	// On top of the stack: your rating, or 👍 when you haven't rated.
	const top = $derived(value ?? 'up');
	// Closed: the top chip moves to the front (right); the other two peek out behind it.
	const order = (r: Rating) =>
		expanded
			? 0
			: r === top
				? 3
				: RATINGS.filter((x) => x.value !== top).findIndex((x) => x.value === r) + 1;

	function press(r: Rating) {
		if (!expanded) {
			open = true;
			return;
		}
		onchange(value === r ? null : r);
		if (stacked) open = false;
	}

	// Close the fan when tapping elsewhere or pressing Escape.
	$effect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => {
			if (root && !root.contains(e.target as Node)) open = false;
		};
		const esc = (e: KeyboardEvent) => {
			if (e.key === 'Escape') open = false;
		};
		document.addEventListener('pointerdown', away);
		document.addEventListener('keydown', esc);
		return () => {
			document.removeEventListener('pointerdown', away);
			document.removeEventListener('keydown', esc);
		};
	});
</script>

<div
	bind:this={root}
	class="picker"
	class:stacked
	class:open={expanded}
	role="group"
	aria-label={stacked && !expanded
		? `Your rating: ${RATINGS.find((r) => r.value === value)?.label ?? 'not rated'}`
		: 'Your rating'}
>
	{#each RATINGS as r, i (r.value)}
		<button
			type="button"
			class:on={value === r.value}
			class:top={stacked && top === r.value}
			style:order={stacked ? order(r.value) : null}
			style:z-index={stacked && !expanded ? order(r.value) : null}
			style:margin-left={!stacked
				? null
				: expanded
					? i > 0
						? '0.375rem'
						: '0'
					: order(r.value) > 1
						? '-1.75rem'
						: '0'}
			aria-pressed={expanded ? value === r.value : undefined}
			aria-expanded={stacked && !expanded ? false : undefined}
			aria-label={expanded ? r.label : 'Rate this book'}
			title={expanded ? r.label : 'Rate'}
			tabindex={stacked && !expanded && top !== r.value ? -1 : 0}
			{disabled}
			onclick={() => press(r.value)}
		>
			<span aria-hidden="true">{r.emoji}</span>
			{#if !stacked}<span class="text">{r.label}</span>{/if}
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
		justify-content: center;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		background: var(--cinder-surface-canvas);
		color: inherit;
		font: inherit;
		font-size: var(--cinder-text-sm);
		cursor: pointer;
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

	/* Stacked: round chips overlapping, fanning out when open. */
	.stacked {
		flex-wrap: nowrap;
		gap: 0;
		align-items: center;
	}
	.stacked button {
		position: relative;
		width: 2.25rem;
		height: 2.25rem;
		padding: 0;
		box-shadow: 0 0 0 2px var(--cinder-surface-canvas);
		transition:
			margin 0.2s ease,
			opacity 0.2s ease,
			transform 0.2s ease;
	}
	/* Closed: the top chip in front and full colour, the others peeking behind. */
	.stacked:not(.open) button {
		transform: scale(0.9);
		border-color: var(--cinder-border-strong);
		background: var(--cinder-surface-raised);
	}
	.stacked:not(.open) button:not(.top) > span {
		opacity: 0.45;
	}
	.stacked:not(.open) button.top {
		transform: none;
		background: var(--cinder-surface-canvas);
	}
	.stacked:not(.open) button.top.on {
		background: var(--cinder-accent-background);
	}
	@media (prefers-reduced-motion: reduce) {
		.stacked button {
			transition: none;
		}
	}
</style>
