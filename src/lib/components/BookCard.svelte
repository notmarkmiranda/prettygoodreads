<script lang="ts">
	import Card from '@lostgradient/cinder/card';
	import Progress from '@lostgradient/cinder/progress';
	import Badge from '@lostgradient/cinder/badge';
	import Alert from '@lostgradient/cinder/alert';
	import Button from '@lostgradient/cinder/button';
	import NumberInput from '@lostgradient/cinder/number-input';
	import { tick } from 'svelte';
	import { addLog, type Book, type ProgressRow } from '#lib/data.ts';
	import { summarize, localToday, daysBetween, type GoalStatus } from '#lib/progress.ts';
	import { formatDate, pct } from '#lib/format.ts';
	import { offerUndo } from '#lib/undo.svelte.ts';

	let {
		book,
		days,
		onlogged
	}: { book: Book; days: ProgressRow[]; onlogged?: () => void | Promise<void> } = $props();

	const today = localToday();
	const s = $derived(summarize(book, days, today));
	const t = $derived(s.todayTarget);

	// Inline quick log: today's date only; backdating lives on the full log page.
	let logging = $state(false);
	let percent = $state<number | null>(null);
	let saving = $state(false);
	let logError = $state('');
	const invalid = $derived(percent === null || percent < 0 || percent > 100);
	const lower = $derived(!invalid && percent! < s.current);

	async function openLog() {
		logging = true;
		percent = null;
		logError = '';
		await tick();
		document.getElementById(`quick-${book.id}`)?.focus();
	}

	async function saveLog(e: SubmitEvent) {
		e.preventDefault();
		if (invalid || saving) return;
		saving = true;
		logError = '';
		try {
			const value = percent!;
			const id = await addLog(book.id, today, value);
			offerUndo(id, `Logged ${pct(value, 1)} · ${book.title}`);
			logging = false;
			await onlogged?.();
		} catch (err) {
			logError = (err as Error).message;
		} finally {
			saving = false;
		}
	}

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
			</div>
		</div>
		<strong class="percent">{pct(s.current)}</strong>
	</div>

	<Progress value={s.current} max={100} ariaLabel={`${book.title} progress`} />

	{#if t}
		<p class={`target ${t.reached ? 'hit' : t.loggedToday ? 'short' : 'open'}`}>
			<span class="label">Today’s target</span>
			<strong>{pct(t.target, 1)}</strong>
			<span class="detail">
				{#if t.reached}✓ hit{:else}{pct(t.remaining, 1)} to go{/if}
			</span>
		</p>
	{/if}

	<ul class="facts">
		{#if s.requiredPace !== null && book.goal_date}
			<li>
				Need <strong>{pct(s.requiredPace, 1)}/day</strong> to finish by {formatDate(book.goal_date)}
			</li>
		{:else if book.goal_type === 'pace' && book.goal_pace}
			<li>Goal pace {pct(book.goal_pace, 1)}/day</li>
		{/if}
		<li>
			{#if s.estFinish}Estimated finish {formatDate(s.estFinish)}{:else}Log a few days to see an
				estimated finish{/if}
		</li>
	</ul>

	{#if s.dueWarning}<Alert variant="warning">{dueText}</Alert>{/if}

	{#if logging}
		<form class="quick" onsubmit={saveLog}>
			<div class="quick-row">
				<NumberInput
					id={`quick-${book.id}`}
					label="Where are you now?"
					adornment="%"
					size="lg"
					commitWhileTyping
					min={0}
					max={100}
					value={percent}
					onValueChange={(v) => (percent = v)}
					inputmode="decimal"
				/>
			</div>
			{#if lower}
				<p class="hint warn">Lower than your current {pct(s.current)}. You can still save it.</p>
			{:else if percent === 100}
				<p class="hint">100% marks the book finished.</p>
			{/if}
			{#if logError}<Alert variant="danger">{logError}</Alert>{/if}
			<div class="quick-actions">
				<Button
					type="submit"
					variant="primary"
					size="lg"
					loading={saving}
					disabled={invalid}
					label="Save"
				/>
				<Button variant="ghost" size="lg" label="Cancel" onclick={() => (logging = false)} />
			</div>
			<a class="other-day" href={`/book/${book.id}/log`}>Log a different day →</a>
		</form>
	{:else}
		<Button variant="primary" size="lg" fullWidth label="Log progress" onclick={openLog} />
	{/if}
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
	.quick {
		display: grid;
		gap: 0.75rem;
	}
	.quick-row :global(.cinder-number-input),
	.quick-row :global(input) {
		width: 100%;
	}
	.quick-row :global(input) {
		font-size: 2rem;
		text-align: center;
	}
	.quick-actions {
		display: grid;
		grid-template-columns: 2fr 1fr;
		gap: 0.5rem;
	}
	.hint {
		margin: 0;
		color: var(--cinder-text-muted);
	}
	.hint.warn {
		color: var(--cinder-status-warning-text);
	}
	.other-day {
		justify-self: center;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-sm);
		text-decoration: none;
	}
	.target {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		margin: 0;
		padding: 0.6rem 0.75rem;
		border-radius: 0.5rem;
		background: var(--cinder-surface-inset);
		font-variant-numeric: tabular-nums;
	}
	.target .label {
		color: var(--cinder-text-muted);
	}
	.target strong {
		font-size: 1.15rem;
	}
	.target .detail {
		margin-inline-start: auto;
		font-weight: 600;
	}
	.target.hit {
		background: var(--cinder-status-success-background);
	}
	.target.hit .detail {
		color: var(--cinder-status-success-text);
	}
	.target.short .detail {
		color: var(--cinder-status-danger-text);
	}
</style>
