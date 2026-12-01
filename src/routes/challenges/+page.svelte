<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import ChallengeCard from '#lib/components/ChallengeCard.svelte';
	import StreakLine from '#lib/components/StreakLine.svelte';
	import { loadChallengeData, withProgress, type ChallengeData } from '#lib/challengeData.ts';
	import { streaks } from '#lib/challenges.ts';
	import { localToday } from '#lib/progress.ts';

	let data = $state<ChallengeData | null>(null);
	let error = $state('');
	let showPast = $state(false);

	loadChallengeData()
		.then((d) => (data = d))
		.catch((e) => (error = (e as Error).message));

	const groups = $derived(data ? withProgress(data) : null);
	const streak = $derived(
		data
			? streaks(
					data.days.map((d) => d.logged_on),
					localToday()
				)
			: { current: 0, longest: 0 }
	);
</script>

<a class="back" href="/">← Reading</a>
<header class="bar">
	<h1 class="page-title">Challenges</h1>
	<span class="write-only"><Button href="/challenges/new" size="sm" label="New challenge" /></span>
</header>

{#if error}
	<Alert variant="danger" heading="Couldn't load challenges">{error}</Alert>
{:else if !groups}
	<div class="loading"><Spinner label="Loading challenges" /></div>
{:else}
	<StreakLine {...streak} />

	{#if groups.active.length + groups.upcoming.length + groups.past.length === 0}
		<section class="empty">
			<p>
				Set yourself a goal: a number of books or pages for the year or a month, books with a tag or
				from someone who recommends them, or a list of reading prompts. Progress fills in from what
				you log, so there's nothing extra to track.
			</p>
			<span class="write-only">
				<Button href="/challenges/new" variant="primary" label="Create a challenge" />
			</span>
		</section>
	{/if}

	{#if groups.active.length}
		<h2>Active</h2>
		<div class="list">
			{#each groups.active as x (x.challenge.id)}
				<ChallengeCard challenge={x.challenge} progress={x.progress} />
			{/each}
		</div>
	{/if}

	{#if groups.upcoming.length}
		<h2>Coming up</h2>
		<div class="list">
			{#each groups.upcoming as x (x.challenge.id)}
				<ChallengeCard challenge={x.challenge} progress={x.progress} />
			{/each}
		</div>
	{/if}

	{#if groups.past.length}
		<h2>
			<button type="button" class="toggle" onclick={() => (showPast = !showPast)}>
				Past ({groups.past.length}) {showPast ? '▾' : '▸'}
			</button>
		</h2>
		{#if showPast}
			<div class="list">
				{#each groups.past as x (x.challenge.id)}
					<ChallengeCard challenge={x.challenge} progress={x.progress} />
				{/each}
			</div>
		{/if}
	{/if}
{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	.bar {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
	}
	.loading {
		display: grid;
		place-items: center;
		padding: 3rem;
	}
	h2 {
		margin: 1.5rem 0 0.5rem;
		font-size: 1.1rem;
	}
	.list {
		display: grid;
		gap: 0.75rem;
	}
	.empty {
		display: grid;
		gap: 1rem;
		margin-top: 1rem;
	}
	.empty p {
		margin: 0;
		color: var(--cinder-text-muted);
	}
	.toggle {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
</style>
