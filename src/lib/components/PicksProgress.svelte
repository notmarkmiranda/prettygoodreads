<script lang="ts">
	import type { PicksProgressEvent } from '#lib/contracts/agentApi.ts';
	import {
		loadShowReasoning,
		progressSteps,
		reasoningText,
		saveShowReasoning,
		type ReasoningPart
	} from '#lib/picksProgress.ts';

	// The steps a picks run streamed: live under "Finding picks…", then folded
	// behind "How these were picked" on the set they made. Admins can also show
	// the model's own words. Titles and reasons are untrusted: text only.
	interface Props {
		events: PicksProgressEvent[];
		reasoning: ReasoningPart[];
		/** The run is still going (the newest step gets a spinner). */
		running: boolean;
		isAdmin: boolean;
	}
	let { events, reasoning, running, isAdmin }: Props = $props();

	const steps = $derived(progressSteps(events, running));
	const words = $derived(reasoningText(reasoning));
	let showReasoning = $state(loadShowReasoning());

	function toggleReasoning() {
		showReasoning = !showReasoning;
		saveShowReasoning(showReasoning);
	}
</script>

{#snippet list()}
	<ol class="steps" aria-live={running ? 'polite' : undefined}>
		{#each steps as s (s.key)}
			<li>
				{#if s.finished}
					<span class="mark" aria-hidden="true">✓</span>
				{:else}
					<span class="mark spinner" aria-hidden="true"></span>
				{/if}
				<span class="sr-only">{s.finished ? 'Done:' : 'Working:'}</span>
				<span class="text">
					{s.text}
					{#if s.rejected.length}
						<ul class="rejected">
							{#each s.rejected as line, i (i)}
								<li>{line}</li>
							{/each}
						</ul>
					{/if}
				</span>
			</li>
		{/each}
	</ol>
	{#if isAdmin}
		<button type="button" class="toggle" aria-pressed={showReasoning} onclick={toggleReasoning}>
			{showReasoning ? 'Hide reasoning' : 'Show reasoning'}
		</button>
		{#if showReasoning}
			<pre class="reasoning">{words ||
					(running ? 'Waiting for the model…' : 'No reasoning was streamed for these picks.')}</pre>
		{/if}
	{/if}
{/snippet}

{#if running}
	{#if steps.length || isAdmin}
		<div class="progress">{@render list()}</div>
	{/if}
{:else if steps.length}
	<details class="progress">
		<summary>How these were picked</summary>
		{@render list()}
	</details>
{/if}

<style>
	.progress {
		display: grid;
		gap: 0.5rem;
		font-size: var(--cinder-text-sm);
	}
	summary {
		color: var(--cinder-text-muted);
		cursor: pointer;
	}
	details[open] summary {
		margin-bottom: 0.5rem;
	}
	.steps {
		display: grid;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.steps > li {
		display: flex;
		gap: 0.5rem;
		align-items: flex-start;
	}
	.text {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.mark {
		flex: none;
		display: grid;
		place-items: center;
		width: 1rem;
		height: 1.25rem;
		color: var(--cinder-accent-text);
	}
	.spinner::before {
		content: '';
		width: 0.75rem;
		height: 0.75rem;
		border: 2px solid var(--cinder-border-muted);
		border-top-color: var(--cinder-accent-solid);
		border-radius: 999px;
		animation: spin 0.9s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spinner::before {
			animation: none;
		}
	}
	.rejected {
		margin: 0.125rem 0 0;
		padding-left: 1rem;
		color: var(--cinder-text-muted);
	}
	.toggle {
		justify-self: start;
		min-height: 2.75rem;
		padding: 0 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		background: none;
		color: var(--cinder-text-muted);
		font: inherit;
		cursor: pointer;
	}
	.toggle:focus-visible {
		outline: 2px solid var(--cinder-accent-solid);
		outline-offset: 2px;
	}
	.reasoning {
		max-height: 16rem;
		margin: 0;
		overflow: auto;
		padding: 0.5rem;
		border-radius: 0.5rem;
		background: var(--cinder-surface-inset);
		color: var(--cinder-text-muted);
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: var(--cinder-text-xs);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
