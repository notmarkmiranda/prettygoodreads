<script lang="ts">
	import Card from '@lostgradient/cinder/card';
	import Progress from '@lostgradient/cinder/progress';
	import Badge from '@lostgradient/cinder/badge';
	import Alert from '@lostgradient/cinder/alert';
	import Button from '@lostgradient/cinder/button';
	import type { Book, ProgressRow } from '#lib/data.ts';
	import { summarize, localToday, daysBetween, type GoalStatus } from '#lib/progress.ts';
	import { formatDate, pct } from '#lib/format.ts';

	let { book, days }: { book: Book; days: ProgressRow[] } = $props();

	const today = localToday();
	const s = $derived(summarize(book, days, today));

	const STATUS: Record<GoalStatus, { label: string; variant: 'success' | 'info' | 'warning' }> = {
		ahead: { label: 'Ahead', variant: 'success' },
		'on-track': { label: 'On track', variant: 'info' },
		behind: { label: 'Behind', variant: 'warning' }
	};

	const dueIn = $derived(book.due_date ? daysBetween(today, book.due_date) : null);
	const dueText = $derived(
		dueIn === null
			? ''
			: dueIn < 0
				? `Library due date passed (${formatDate(book.due_date)}).`
				: dueIn <= 3
					? `Due back ${dueIn === 0 ? 'today' : dueIn === 1 ? 'tomorrow' : `in ${dueIn} days`}.`
					: `Estimated finish ${formatDate(s.estFinish)} is after the due date (${formatDate(book.due_date)}).`
	);
</script>

<Card class="book-card">
	<div class="top">
		{#if book.cover_url}
			<img class="cover" src={book.cover_url} alt="" loading="lazy" />
		{:else}
			<div class="cover" aria-hidden="true"></div>
		{/if}
		<div class="head">
			<a class="title" href={`/book/${book.id}`}>{book.title}</a>
			{#if book.author}<span class="muted">{book.author}</span>{/if}
			<div class="meta">
				{#if s.status}<Badge variant={STATUS[s.status].variant}>
						{STATUS[s.status].label}
					</Badge>{/if}
				{#if s.today}
					<span class={`today ${s.today}`}>
						{s.today === 'green' ? 'Hit today’s target' : 'Below today’s target'}
					</span>
				{/if}
			</div>
		</div>
		<strong class="percent">{pct(s.current)}</strong>
	</div>

	<Progress value={s.current} max={100} ariaLabel={`${book.title} progress`} />

	<ul class="facts">
		{#if s.requiredPace !== null && book.goal_date}
			<li>
				Need <strong>{pct(s.requiredPace, 1)}/day</strong> to finish by {formatDate(book.goal_date)}
			</li>
		{:else if book.goal_type === 'pace' && book.goal_pace}
			<li>Goal pace {pct(book.goal_pace, 1)}/day · expected {pct(s.expected)} today</li>
		{/if}
		<li>
			{#if s.estFinish}Estimated finish {formatDate(s.estFinish)}{:else}Log a few days to see an
				estimated finish{/if}
		</li>
	</ul>

	{#if s.dueWarning}<Alert variant="warning">{dueText}</Alert>{/if}

	<Button
		href={`/book/${book.id}/log`}
		variant="primary"
		size="lg"
		fullWidth
		label="Log progress"
	/>
</Card>

<style>
	:global(.book-card) {
		display: grid;
		gap: 0.75rem;
	}
	.top {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
	}
	.head {
		display: grid;
		gap: 0.25rem;
		flex: 1;
		min-width: 0;
	}
	.title {
		font-weight: 700;
		font-size: 1.05rem;
		color: inherit;
		text-decoration: none;
	}
	.meta {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		flex-wrap: wrap;
	}
	.percent {
		font-size: 1.5rem;
		font-variant-numeric: tabular-nums;
	}
	.facts {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.25rem;
		color: var(--cinder-text-muted);
	}
	.facts strong {
		color: var(--cinder-text-default);
	}
	.today {
		font-size: var(--cinder-text-sm);
		font-weight: 600;
	}
	.today::before {
		content: '';
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		margin-inline-end: 0.35rem;
		border-radius: 50%;
		background: currentColor;
	}
	.today.green {
		color: var(--cinder-status-success-text);
	}
	.today.red {
		color: var(--cinder-status-danger-text);
	}
</style>
