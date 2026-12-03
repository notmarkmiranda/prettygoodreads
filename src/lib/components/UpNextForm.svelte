<script lang="ts" module>
	export interface UpNextFormValue {
		title: string;
		author: string;
		cover_url: string | null;
		external_id: string | null;
		total_pages: number | null;
		/** 'none' = just want to read it; otherwise a library hold. */
		hold: 'none' | 'waiting' | 'ready';
		wait_weeks: number | null;
		hold_position: number | null;
		/** Where a new book goes in your order (adding only). */
		position: 'top' | 'bottom' | 'number';
		position_number: number | null;
		tags: string[];
		referred_by: string;
	}
</script>

<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import NumberInput from '@lostgradient/cinder/number-input';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import Alert from '@lostgradient/cinder/alert';
	import BookExtras from './BookExtras.svelte';
	import { expectedFromWeeks } from '#lib/holds.ts';
	import { localToday } from '#lib/progress.ts';
	import { formatDate } from '#lib/format.ts';
	import { settings } from '#lib/settings.svelte.ts';

	interface Props {
		value: UpNextFormValue;
		submitLabel: string;
		busy?: boolean;
		/** Show the Top / Bottom / # choice; pass the current queue length. */
		queueSize?: number | null;
		/** The picked search result, for tag suggestions from its subjects. */
		source?: { subjects?: string[]; categories?: string[] } | null;
		onsubmit: (value: UpNextFormValue) => void;
	}

	let {
		value = $bindable(),
		submitLabel,
		busy = false,
		queueSize = null,
		source = null,
		onsubmit
	}: Props = $props();

	// Where it lands in the numbered order once added.
	const landing = $derived.by(() => {
		if (queueSize === null) return null;
		const n = queueSize + 1;
		if (value.position === 'top') return 1;
		if (value.position === 'number' && value.position_number)
			return Math.min(Math.max(Math.round(value.position_number), 1), n);
		return n;
	});
	let error = $state('');

	function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!value.title.trim()) return (error = 'Add a title.');
		onsubmit({ ...value, title: value.title.trim() });
	}
</script>

<form class="up-next-form" onsubmit={submit}>
	<Input id="un-title" label="Title" bind:value={value.title} required size="lg" />
	<Input id="un-author" label="Author" bind:value={value.author} optional />
	<BookExtras idPrefix="un" bind:tags={value.tags} bind:referred_by={value.referred_by} {source} />
	<NumberInput
		commitWhileTyping
		id="un-pages"
		label="Total pages"
		description="Optional; you can set it when you start"
		value={value.total_pages}
		min={1}
		onValueChange={(v) => (value.total_pages = v)}
	/>

	{#if settings.library_holds}
		<SegmentedControl
			id="un-hold"
			label="Library hold"
			selectionMode="single"
			bind:value={value.hold}
			fullWidth
		>
			<Segment value="none">No hold</Segment>
			<Segment value="waiting">On hold</Segment>
			<Segment value="ready">Ready</Segment>
		</SegmentedControl>

		{#if value.hold === 'waiting'}
			<div class="row">
				<NumberInput
					commitWhileTyping
					id="un-wait"
					label="Estimated wait"
					adornment="weeks"
					description={value.wait_weeks
						? `Around ${formatDate(expectedFromWeeks(value.wait_weeks, localToday()))}`
						: 'From Libby, optional'}
					value={value.wait_weeks}
					min={0}
					step={1}
					onValueChange={(v) => (value.wait_weeks = v)}
				/>
				<NumberInput
					commitWhileTyping
					id="un-position"
					label="Place in line"
					description="Optional"
					value={value.hold_position}
					min={1}
					onValueChange={(v) => (value.hold_position = v)}
				/>
			</div>
		{:else if value.hold === 'ready'}
			<p class="muted">Ready to borrow. Start it when you check it out.</p>
		{/if}
	{/if}

	{#if queueSize !== null && !(settings.library_holds && value.hold === 'ready')}
		<div class="position">
			<SegmentedControl
				id="un-position-choice"
				label="Position in Up next"
				selectionMode="single"
				bind:value={value.position}
				fullWidth
			>
				<Segment value="top">Top</Segment>
				<Segment value="bottom">Bottom</Segment>
				<Segment value="number">Number</Segment>
			</SegmentedControl>
			{#if value.position === 'number'}
				<NumberInput
					commitWhileTyping
					id="un-position-number"
					label="Number"
					min={1}
					value={value.position_number}
					onValueChange={(v) => (value.position_number = v)}
					inputmode="numeric"
				/>
			{/if}
			<p class="muted">Goes to #{landing} of {(queueSize ?? 0) + 1}</p>
		</div>
	{:else if queueSize !== null}
		<p class="muted">Ready holds are pinned above your numbered order.</p>
	{/if}

	{#if error}<Alert variant="danger">{error}</Alert>{/if}

	<Button type="submit" variant="primary" size="lg" fullWidth loading={busy} label={submitLabel} />
</form>

<style>
	.up-next-form {
		display: grid;
		gap: 1rem;
	}
	.position {
		display: grid;
		gap: 0.5rem;
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}
	p {
		margin: 0;
	}
</style>
