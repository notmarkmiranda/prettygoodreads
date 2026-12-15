<script lang="ts">
	import { selectOnTap } from '#lib/selectOnTap.ts';
	import Card from '@lostgradient/cinder/card';
	import Progress from '@lostgradient/cinder/progress';
	import Badge from '@lostgradient/cinder/badge';
	import Alert from '@lostgradient/cinder/alert';
	import Button from '@lostgradient/cinder/button';
	import NumberInput from '@lostgradient/cinder/number-input';
	import { tick } from 'svelte';
	import { addLog, deleteLog, updateBook, type Book, type ProgressRow } from '#lib/data.ts';
	import {
		summarize,
		localToday,
		daysBetween,
		pageToPercent,
		percentToPage,
		type GoalStatus
	} from '#lib/progress.ts';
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
	// Pages books take a page number; everything is stored as a percent.
	const byPages = $derived(book.track_by === 'pages' && !!book.total_pages);
	const total = $derived(book.total_pages ?? 0);
	let logging = $state(false);
	let entry = $state<number | null>(null);
	let saving = $state(false);
	let logError = $state('');
	const percent = $derived(entry === null ? null : byPages ? pageToPercent(entry, total) : entry);
	const invalid = $derived(entry === null || entry < 0 || (byPages ? entry > total : entry > 100));
	const lower = $derived(!invalid && percent! < s.current);
	const currentPage = $derived(byPages ? percentToPage(s.current, total) : null);

	async function openLog() {
		logging = true;
		// Start at the last logged value so + and − step from it (typing replaces it).
		entry = byPages ? currentPage : s.current;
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
			const what = byPages ? `page ${entry} (${pct(value)})` : pct(value, 1);
			offerUndo(`Logged ${what} · ${book.title}`, () => deleteLog(id));
			logging = false;
			await onlogged?.();
		} catch (err) {
			logError = (err as Error).message;
		} finally {
			saving = false;
		}
	}

	// One tap to finish: a 100% log for today (the database marks the book finished).
	let finishing = $state(false);
	let finishError = $state('');
	async function markFinished() {
		if (finishing) return;
		finishing = true;
		finishError = '';
		try {
			const id = await addLog(book.id, today, 100);
			offerUndo(`Finished · ${book.title}`, () => deleteLog(id));
			await onlogged?.();
		} catch (err) {
			finishError = (err as Error).message;
		} finally {
			finishing = false;
		}
	}

	// Scheduled for a later day: start it now instead. A date goal keeps its date.
	async function startToday() {
		if (finishing) return;
		finishing = true;
		finishError = '';
		try {
			await updateBook(book.id, { started_on: today });
			await onlogged?.();
		} catch (err) {
			finishError = (err as Error).message;
		} finally {
			finishing = false;
		}
	}
	const startsText = $derived(
		s.startsIn === null ? '' : s.startsIn === 1 ? 'tomorrow' : `in ${s.startsIn} days`
	);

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
			{#if byPages}<span class="muted">Page {currentPage} of {total}</span>{/if}
			<div class="meta">
				{#if s.startsIn !== null}<Badge variant="neutral">Scheduled</Badge>{/if}
				{#if s.status}<Badge variant={STATUS[s.status].variant}>
						{STATUS[s.status].label}
					</Badge>{/if}
			</div>
		</div>
		<strong class="percent">{pct(s.current)}</strong>
	</div>

	{#if s.startsIn !== null}
		<p class="starts">
			Starts <strong>{formatDate(book.started_on)}</strong> · {startsText}
		</p>
	{:else}
		<Progress value={s.current} max={100} ariaLabel={`${book.title} progress`} />
	{/if}

	{#if t}
		<p class={`target ${t.reached ? 'hit' : t.loggedToday ? 'short' : 'open'}`}>
			<span class="label">Today’s target</span>
			{#if byPages}
				<strong>page {percentToPage(t.target, total)}</strong>
				<span class="detail">
					{#if t.reached}✓ hit{:else}{Math.max(
							percentToPage(t.target, total) - percentToPage(t.current, total),
							1
						)} pages to go{/if}
				</span>
			{:else}
				<strong>{pct(t.target, 1)}</strong>
				<span class="detail">
					{#if t.reached}✓ hit{:else}{pct(t.remaining, 1)} to go{/if}
				</span>
			{/if}
		</p>
	{/if}

	<ul class="facts">
		{#if s.requiredPace !== null && book.goal_date}
			<li>
				{s.startsIn !== null ? 'Plan' : 'Need'} <strong>{pct(s.requiredPace, 1)}/day</strong> to
				finish by {formatDate(book.goal_date)}
			</li>
		{:else if book.goal_type === 'pace' && book.goal_pace}
			<li>Goal pace {pct(book.goal_pace, 1)}/day</li>
		{/if}
		{#if s.startsIn === null}
			<li>
				{#if s.estFinish}Estimated finish {formatDate(s.estFinish)}{:else}Log a few days to see an
					estimated finish{/if}
			</li>
		{/if}
	</ul>

	{#if s.dueWarning}<Alert variant="warning">{dueText}</Alert>{/if}

	<div class="write-only">
		{#if logging}
			<form class="quick" onsubmit={saveLog}>
				<div class="quick-row" use:selectOnTap>
					{#if byPages}
						<NumberInput
							id={`quick-${book.id}`}
							label="What page are you on?"
							adornment={`of ${total}`}
							size="lg"
							commitWhileTyping
							min={0}
							value={entry}
							onValueChange={(v) => (entry = v)}
							inputmode="numeric"
						/>
					{:else}
						<NumberInput
							id={`quick-${book.id}`}
							label="Where are you now?"
							adornment="%"
							size="lg"
							commitWhileTyping
							min={0}
							value={entry}
							onValueChange={(v) => (entry = v)}
							inputmode="decimal"
						/>
					{/if}
				</div>
				{#if byPages && entry !== null && !invalid}
					<p class="hint">Page {entry} of {total} = <strong>{pct(percent, 1)}</strong></p>
				{:else if byPages && entry !== null && entry > total}
					<p class="hint warn">The book has {total} pages.</p>
				{:else if !byPages && entry !== null && entry > 100}
					<p class="hint warn">Percent can't be more than 100.</p>
				{/if}
				{#if lower}
					<p class="hint warn">
						Lower than where you are ({byPages ? `page ${currentPage}` : pct(s.current)}). You can
						still save it.
					</p>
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
			<div class="card-actions">
				{#if s.startsIn !== null}
					<Button
						variant="primary"
						size="lg"
						label="Start today"
						loading={finishing}
						onclick={startToday}
					/>
					<Button variant="secondary" size="lg" href={`/book/${book.id}`} label="Edit" />
				{:else}
					<Button variant="primary" size="lg" label="Log progress" onclick={openLog} />
					<Button
						variant="secondary"
						size="lg"
						label="Mark finished"
						loading={finishing}
						onclick={markFinished}
					/>
				{/if}
			</div>
			{#if finishError}<Alert variant="danger">{finishError}</Alert>{/if}
		{/if}
	</div>
</Card>

<style>
	/* Cinder's Card wraps its children in a block-level body, so space them there. */
	:global(.book-card .cinder-card__body) {
		display: grid;
		gap: 0.875rem;
	}
	.starts {
		margin: 0;
		color: var(--cinder-text-muted);
	}
	.starts strong {
		color: var(--cinder-text-default);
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
	.card-actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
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
