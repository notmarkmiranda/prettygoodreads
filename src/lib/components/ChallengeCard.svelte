<script lang="ts">
	import Progress from '@lostgradient/cinder/progress';
	import {
		paceLabel,
		periodLabel,
		type Challenge,
		type ChallengeProgress
	} from '#lib/challenges.ts';

	let {
		challenge,
		progress,
		compact = false,
		link = true
	}: {
		challenge: Challenge;
		progress: ChallengeProgress;
		compact?: boolean;
		/** False on the challenge's own page. */
		link?: boolean;
	} = $props();

	const unit = $derived(
		challenge.kind === 'pages' ? 'pages' : challenge.kind === 'books' ? 'books' : 'prompts'
	);
	const pace = $derived(paceLabel(challenge, progress));
	const tone = $derived(
		progress.done || pace === 'On track' || pace.endsWith('ahead')
			? 'good'
			: pace.endsWith('behind')
				? 'behind'
				: 'neutral'
	);
</script>

<svelte:element
	this={link ? 'a' : 'div'}
	class="challenge"
	class:compact
	href={link ? `/challenges/${challenge.id}` : undefined}
>
	<div class="row">
		<strong class="title">{challenge.title}</strong>
		<span class="pace {tone}">{progress.done ? '✓ Done' : pace}</span>
	</div>
	<Progress
		value={Math.min(progress.current, progress.target || 1)}
		max={progress.target || 1}
		ariaLabel={`${challenge.title} progress`}
	/>
	<div class="row muted small">
		<span>{progress.current.toLocaleString()} of {progress.target.toLocaleString()} {unit}</span>
		{#if !compact}
			<span>
				{#if progress.state === 'active' && !progress.done && challenge.kind !== 'checklist'}
					On pace for {progress.projection.toLocaleString()} · {periodLabel(challenge)}
				{:else}
					{periodLabel(challenge)}
				{/if}
			</span>
		{/if}
	</div>
</svelte:element>

<style>
	.challenge {
		display: grid;
		gap: 0.5rem;
		padding: 0.875rem 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
		color: inherit;
		text-decoration: none;
	}
	.challenge.compact {
		padding: 0.75rem;
		gap: 0.375rem;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		align-items: baseline;
	}
	.title {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pace {
		flex: none;
		font-size: var(--cinder-text-sm);
		font-weight: 600;
	}
	.pace.good {
		color: var(--cinder-status-success-text);
	}
	.pace.behind {
		color: var(--cinder-status-warning-text);
	}
	.pace.neutral {
		color: var(--cinder-text-muted);
	}
	.small {
		font-size: var(--cinder-text-sm);
	}
</style>
