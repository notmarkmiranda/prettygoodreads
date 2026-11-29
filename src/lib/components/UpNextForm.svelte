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
	}
</script>

<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import NumberInput from '@lostgradient/cinder/number-input';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import Alert from '@lostgradient/cinder/alert';
	import { expectedFromWeeks } from '#lib/holds.ts';
	import { localToday } from '#lib/progress.ts';
	import { formatDate } from '#lib/format.ts';

	interface Props {
		value: UpNextFormValue;
		submitLabel: string;
		busy?: boolean;
		onsubmit: (value: UpNextFormValue) => void;
	}

	let { value = $bindable(), submitLabel, busy = false, onsubmit }: Props = $props();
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
	<NumberInput
		commitWhileTyping
		id="un-pages"
		label="Total pages"
		description="Optional; you can set it when you start"
		value={value.total_pages}
		min={1}
		onValueChange={(v) => (value.total_pages = v)}
	/>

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

	{#if error}<Alert variant="danger">{error}</Alert>{/if}

	<Button type="submit" variant="primary" size="lg" fullWidth loading={busy} label={submitLabel} />
</form>

<style>
	.up-next-form {
		display: grid;
		gap: 1rem;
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
