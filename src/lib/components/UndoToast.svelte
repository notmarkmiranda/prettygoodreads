<script lang="ts">
	import { undo, runUndo, dismissUndo } from '#lib/undo.svelte.ts';
</script>

<div class="toast-slot" aria-live="polite">
	{#if undo.pending}
		<div class="toast" role="status">
			<span class="message">{undo.error || undo.pending.message}</span>
			{#if !undo.error}
				<button type="button" class="undo" onclick={runUndo} disabled={undo.busy}>
					{undo.busy ? 'Undoing…' : 'Undo'}
				</button>
			{/if}
			<button type="button" class="close" onclick={dismissUndo} aria-label="Dismiss">×</button>
		</div>
	{/if}
</div>

<style>
	/* Sits just above the bottom tab bar. */
	.toast-slot {
		position: fixed;
		bottom: calc(4rem + env(safe-area-inset-bottom));
		left: var(--safe-left);
		right: var(--safe-right);
		display: grid;
		justify-items: center;
		padding: 0 1rem;
		pointer-events: none;
		z-index: 20;
	}
	.toast {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		max-width: 38rem;
		padding: 0.5rem 0.5rem 0.5rem 1rem;
		border-radius: 0.75rem;
		background: var(--cinder-surface-inverse);
		color: var(--cinder-text-inverse);
		box-shadow: 0 6px 24px rgb(0 0 0 / 0.25);
		pointer-events: auto;
	}
	.message {
		flex: 1;
		min-width: 0;
	}
	button {
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
		min-height: 2.75rem;
		padding: 0 0.75rem;
		border-radius: 0.5rem;
	}
	.undo {
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.undo:hover,
	.close:hover {
		background: rgb(255 255 255 / 0.12);
	}
	.close {
		font-size: 1.25rem;
		opacity: 0.7;
	}
</style>
