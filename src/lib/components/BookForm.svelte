<script lang="ts" module>
	export interface BookFormValue {
		title: string;
		author: string;
		cover_url: string | null;
		external_id: string | null;
		total_pages: number | null;
		start_percent: number;
		started_on: string;
		goal_type: 'date' | 'pace' | null;
		goal_date: string | null;
		goal_pace: number | null;
		due_date: string | null;
		track_by: 'percent' | 'pages';
		tags: string[];
		referred_by: string;
	}
</script>

<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import NumberInput from '@lostgradient/cinder/number-input';
	import DatePicker from '@lostgradient/cinder/date-picker';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import Alert from '@lostgradient/cinder/alert';
	import BookExtras from './BookExtras.svelte';
	import { addDays, daysBetween, localToday, pageToPercent, percentToPage } from '#lib/progress.ts';
	import { formatDate } from '#lib/format.ts';

	interface Props {
		value: BookFormValue;
		submitLabel: string;
		busy?: boolean;
		/** The picked search result, for tag suggestions from its subjects. */
		source?: { subjects?: string[]; categories?: string[] } | null;
		onsubmit: (value: BookFormValue) => void;
		/** Starting a book: offer Today / Tomorrow / In a week, and allow a later date. */
		starting?: boolean;
	}

	let {
		value = $bindable(),
		submitLabel,
		busy = false,
		source = null,
		onsubmit,
		starting = false
	}: Props = $props();

	const today = localToday();
	const START_PICKS = [
		{ label: 'Today', days: 0 },
		{ label: 'Tomorrow', days: 1 },
		{ label: 'In a week', days: 7 }
	];
	const later = $derived(starting && value.started_on > today);
	const buttonLabel = $derived(later ? `Start on ${formatDate(value.started_on)}` : submitLabel);

	// Goal picker: quick day counts, a custom date, a pace, or none.
	// "N days" counts the start day: N days means finishing on start + N - 1.
	const QUICK_DAYS = [14, 20, 21];
	type GoalChoice = 'days' | 'date' | 'pace' | 'none';

	function initialChoice(): GoalChoice {
		if (value.goal_type === 'pace') return 'pace';
		if (value.goal_type === 'date' && value.goal_date) {
			return QUICK_DAYS.includes(daysBetween(value.started_on, value.goal_date) + 1)
				? 'days'
				: 'date';
		}
		return 'none';
	}

	let choice = $state<GoalChoice>(initialChoice());
	let days = $state(
		value.goal_type === 'date' && value.goal_date
			? daysBetween(value.started_on, value.goal_date) + 1
			: 20
	);
	let error = $state('');

	// Keep goal_date in sync with the quick-pick day count and start date.
	$effect(() => {
		if (choice === 'days') {
			value.goal_type = 'date';
			value.goal_date = addDays(value.started_on, days - 1);
		} else if (choice === 'date') {
			value.goal_type = 'date';
			value.goal_date ??= addDays(value.started_on, 19);
		} else if (choice === 'pace') {
			value.goal_type = 'pace';
			value.goal_pace ??= 5;
		} else {
			value.goal_type = null;
		}
	});

	function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!value.title.trim()) return (error = 'Add a title.');
		if (value.start_percent < 0 || value.start_percent > 100)
			return (error = 'Starting percent must be 0–100.');
		if (value.goal_type === 'date' && (!value.goal_date || value.goal_date < value.started_on))
			return (error = "The goal date can't be before the start date.");
		if (value.goal_type === 'pace' && !(value.goal_pace && value.goal_pace > 0))
			return (error = 'Set a pace above 0.');
		if (value.track_by === 'pages' && !(value.total_pages && value.total_pages > 0))
			return (error = 'Tracking by pages needs the total page count.');
		onsubmit({
			...value,
			title: value.title.trim(),
			goal_date: value.goal_type === 'date' ? value.goal_date : null,
			goal_pace: value.goal_type === 'pace' ? value.goal_pace : null
		});
	}
</script>

<form class="book-form" onsubmit={submit}>
	<Input id="title" label="Title" bind:value={value.title} required size="lg" />
	<Input id="author" label="Author" bind:value={value.author} optional />
	<BookExtras idPrefix="bk" bind:tags={value.tags} bind:referred_by={value.referred_by} {source} />

	<SegmentedControl
		id="track-by"
		label="Log progress as"
		description={value.track_by === 'pages'
			? 'You enter a page number; it’s saved as a percent of the total pages.'
			: 'For e-books and audiobooks, where the device shows a percent.'}
		selectionMode="single"
		bind:value={value.track_by}
		fullWidth
	>
		<Segment value="percent">Percent</Segment>
		<Segment value="pages">Page number</Segment>
	</SegmentedControl>

	<div class="row">
		<NumberInput
			commitWhileTyping
			id="pages"
			label="Total pages"
			description={value.track_by === 'pages'
				? 'Required for page tracking'
				: 'Kindle and print counts differ'}
			value={value.total_pages}
			min={1}
			onValueChange={(v) => (value.total_pages = v)}
		/>
		{#if value.track_by === 'pages' && value.total_pages}
			<NumberInput
				commitWhileTyping
				id="start"
				label="Starting page"
				value={percentToPage(value.start_percent, value.total_pages)}
				min={0}
				max={value.total_pages}
				onValueChange={(v) => (value.start_percent = pageToPercent(v ?? 0, value.total_pages ?? 0))}
			/>
		{:else}
			<NumberInput
				commitWhileTyping
				id="start"
				label="Starting at"
				adornment="%"
				value={value.start_percent}
				min={0}
				max={100}
				onValueChange={(v) => (value.start_percent = v ?? 0)}
			/>
		{/if}
	</div>

	<DatePicker
		id="started"
		label={starting ? 'Start date' : 'Started'}
		bind:value={value.started_on}
	/>
	{#if starting}
		<div class="start-picks" aria-label="Quick start dates">
			{#each START_PICKS as p (p.days)}
				<Button
					size="sm"
					variant={value.started_on === addDays(today, p.days) ? 'primary' : 'secondary'}
					label={p.label}
					onclick={() => (value.started_on = addDays(today, p.days))}
				/>
			{/each}
		</div>
		{#if later}
			<p class="muted start-note">
				It shows on Home as scheduled until then, and its goal starts that day.
			</p>
		{/if}
	{/if}

	<fieldset>
		<SegmentedControl id="goal" label="Goal" selectionMode="single" bind:value={choice} fullWidth>
			<Segment value="days">Days</Segment>
			<Segment value="date">Date</Segment>
			<Segment value="pace">Pace</Segment>
			<Segment value="none">None</Segment>
		</SegmentedControl>

		{#if choice === 'days'}
			<div class="quick">
				{#each QUICK_DAYS as n (n)}
					<Button
						variant={days === n ? 'primary' : 'secondary'}
						label={`${n} days`}
						onclick={() => (days = n)}
					/>
				{/each}
			</div>
			<p class="muted">Finish by {formatDate(value.goal_date)}</p>
		{:else if choice === 'date'}
			<DatePicker
				id="goal-date"
				label="Finish by"
				min={value.started_on}
				value={value.goal_date ?? undefined}
				onValueChange={(v: string | undefined) => (value.goal_date = v ?? null)}
			/>
		{:else if choice === 'pace'}
			<NumberInput
				commitWhileTyping
				id="pace"
				label="Percent per day"
				adornment="%/day"
				step={0.5}
				min={0.1}
				max={100}
				value={value.goal_pace}
				onValueChange={(v) => (value.goal_pace = v)}
			/>
		{:else}
			<p class="muted">No goal: the card shows an estimated finish from your recent pace.</p>
		{/if}
	</fieldset>

	<DatePicker
		id="due"
		label="Library due date"
		description="Optional. Warns when it's close or you're on track to miss it."
		value={value.due_date ?? undefined}
		onValueChange={(v: string | undefined) => (value.due_date = v ?? null)}
	/>

	{#if error}<Alert variant="danger">{error}</Alert>{/if}

	<Button type="submit" variant="primary" size="lg" fullWidth loading={busy} label={buttonLabel} />
</form>

<style>
	.start-picks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: -0.5rem;
	}
	.start-note {
		margin: -0.5rem 0 0;
		font-size: var(--cinder-text-sm);
	}
	.book-form {
		display: grid;
		gap: 1rem;
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}
	fieldset {
		display: grid;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.quick {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	p {
		margin: 0;
	}
</style>
