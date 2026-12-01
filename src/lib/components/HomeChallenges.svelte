<script lang="ts">
	import ChallengeCard from './ChallengeCard.svelte';
	import StreakLine from './StreakLine.svelte';
	import { listChallenges, listProgress, listPrompts, type Book } from '#lib/data.ts';
	import { withProgress, type ChallengeData } from '#lib/challengeData.ts';
	import { PROMPTS_ENABLED, stateOf, streaks } from '#lib/challenges.ts';
	import { localToday } from '#lib/progress.ts';

	// Shown only to people with an active challenge; nobody else sees anything.
	// `books` comes from the home page, so this refreshes when a log changes them.
	let { books }: { books: Book[] } = $props();

	let data = $state<ChallengeData | null>(null);

	$effect(() => {
		const current = books;
		const today = localToday();
		listChallenges()
			.then(async (challenges) => {
				const counts = (c: (typeof challenges)[number]) =>
					stateOf(c, today) === 'active' && (PROMPTS_ENABLED || c.kind !== 'checklist');
				if (!challenges.some(counts)) return (data = null);
				const [days, prompts] = await Promise.all([listProgress(), listPrompts()]);
				data = { books: current, days, challenges, prompts };
			})
			.catch(() => (data = null)); // never block the home screen
	});

	const active = $derived(data ? withProgress(data).active : []);
	const streak = $derived(
		data
			? streaks(
					data.days.map((d) => d.logged_on),
					localToday()
				)
			: { current: 0, longest: 0 }
	);
</script>

{#if active.length}
	<section class="challenges" aria-labelledby="challenges-heading">
		<div class="heading">
			<h2 id="challenges-heading"><a href="/challenges">Challenges</a></h2>
			<StreakLine {...streak} />
		</div>
		<div class="list">
			{#each active.slice(0, 2) as x (x.challenge.id)}
				<ChallengeCard challenge={x.challenge} progress={x.progress} compact />
			{/each}
		</div>
		<a class="see-all" href="/challenges">
			{active.length > 2 ? `All ${active.length} challenges` : 'Challenges'} →
		</a>
	</section>
{/if}

<style>
	.challenges {
		margin-top: 2rem;
	}
	.heading {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.25rem 1rem;
		margin-bottom: 0.5rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	h2 a {
		color: inherit;
		text-decoration: none;
	}
	.list {
		display: grid;
		gap: 0.5rem;
	}
	.see-all {
		display: block;
		padding: 0.75rem 0;
		color: var(--cinder-accent-text);
		font-weight: 600;
		text-decoration: none;
	}
</style>
