<script lang="ts" module>
	import type { ChallengeKind } from '#lib/challenges.ts';

	export interface PromptDraft {
		text: string;
		rule: 'none' | 'pages' | 'tag' | 'person';
		value: string;
	}

	export interface ChallengeFormValue {
		kind: ChallengeKind;
		period: 'this-year' | 'next-year' | 'this-month' | 'next-month' | 'custom';
		starts_on: string;
		ends_on: string;
		target: number | null;
		tag: string;
		referred_by: string;
		title: string;
		prompts: PromptDraft[];
	}

	/** A few common reading-challenge prompts; the first ticks itself off. */
	export const STARTER_PROMPTS: PromptDraft[] = [
		{ text: 'A book over 500 pages', rule: 'pages', value: '500' },
		{ text: 'A book a friend recommended', rule: 'none', value: '' },
		{ text: 'A classic', rule: 'none', value: '' },
		{ text: 'A book in translation', rule: 'none', value: '' },
		{ text: 'A book by an author new to you', rule: 'none', value: '' },
		{ text: 'A book set somewhere you have never been', rule: 'none', value: '' },
		{ text: 'A reread', rule: 'none', value: '' },
		{ text: 'A book you picked for its cover', rule: 'none', value: '' }
	];
</script>

<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import NumberInput from '@lostgradient/cinder/number-input';
	import DatePicker from '@lostgradient/cinder/date-picker';
	import Select from '@lostgradient/cinder/select';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import Alert from '@lostgradient/cinder/alert';
	import { defaultTitle, monthPeriod, yearPeriod } from '#lib/challenges.ts';
	import { localToday } from '#lib/progress.ts';

	interface Props {
		value: ChallengeFormValue;
		submitLabel: string;
		busy?: boolean;
		/** Editing an existing challenge: its kind is fixed and prompts are managed on its page. */
		editing?: boolean;
		onsubmit: (value: ChallengeFormValue) => void;
	}
	let {
		value = $bindable(),
		submitLabel,
		busy = false,
		editing = false,
		onsubmit
	}: Props = $props();

	const today = localToday();
	const [y, m] = today.split('-').map(Number);

	// Preset periods fill in the dates; Custom leaves them to you.
	$effect(() => {
		const p =
			value.period === 'this-year'
				? yearPeriod(y)
				: value.period === 'next-year'
					? yearPeriod(y + 1)
					: value.period === 'this-month'
						? monthPeriod(y, m)
						: value.period === 'next-month'
							? monthPeriod(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1)
							: null;
		if (p) {
			value.starts_on = p.starts_on;
			value.ends_on = p.ends_on;
		}
	});

	// The title follows the settings until you type your own.
	// svelte-ignore state_referenced_locally
	let titleEdited = $state(editing);
	const suggested = $derived(
		defaultTitle({
			kind: value.kind,
			target: value.target,
			starts_on: value.starts_on,
			ends_on: value.ends_on,
			tag: value.tag.trim().toLowerCase() || null,
			referred_by: value.referred_by.trim() || null
		})
	);
	$effect(() => {
		if (!titleEdited) value.title = suggested;
	});

	const RULES = [
		{ value: 'none', label: 'I pick the book' },
		{ value: 'pages', label: 'Over N pages' },
		{ value: 'tag', label: 'Has tag' },
		{ value: 'person', label: 'Recommended by' }
	] as const;

	let error = $state('');

	function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!value.starts_on || !value.ends_on || value.ends_on < value.starts_on)
			return (error = 'Pick a start date and an end date after it.');
		if (value.kind !== 'checklist' && !(value.target && value.target >= 1))
			return (error = value.kind === 'pages' ? 'How many pages?' : 'How many books?');
		if (value.kind === 'checklist' && !editing) {
			value.prompts = value.prompts.filter((p) => p.text.trim());
			if (!value.prompts.length) return (error = 'Add at least one prompt.');
			const bad = value.prompts.find(
				(p) => p.rule !== 'none' && !(p.rule === 'pages' ? Number(p.value) > 0 : p.value.trim())
			);
			if (bad) return (error = `Finish the rule for "${bad.text}".`);
		}
		if (!value.title.trim()) value.title = suggested;
		onsubmit(value);
	}
</script>

<form class="form" onsubmit={submit}>
	{#if !editing}
		<SegmentedControl
			id="ch-kind"
			label="Challenge"
			selectionMode="single"
			bind:value={value.kind}
			fullWidth
		>
			<Segment value="books">Books</Segment>
			<Segment value="pages">Pages</Segment>
			<Segment value="checklist">Prompts</Segment>
		</SegmentedControl>
	{/if}

	<Select
		id="ch-period"
		label="When"
		bind:value={value.period}
		options={[
			{ value: 'this-year', label: `This year (${y})` },
			{ value: 'next-year', label: `Next year (${y + 1})` },
			{ value: 'this-month', label: 'This month' },
			{ value: 'next-month', label: 'Next month' },
			{ value: 'custom', label: 'Custom dates' }
		]}
	/>
	{#if value.period === 'custom'}
		<div class="two">
			<DatePicker id="ch-start" label="Starts" bind:value={value.starts_on} />
			<DatePicker id="ch-end" label="Ends" bind:value={value.ends_on} />
		</div>
	{/if}

	{#if value.kind !== 'checklist'}
		<NumberInput
			id="ch-target"
			label={value.kind === 'pages' ? 'Pages' : 'Books'}
			commitWhileTyping
			min={1}
			value={value.target}
			onValueChange={(v) => (value.target = v)}
			inputmode="numeric"
		/>
	{/if}

	{#if value.kind === 'books'}
		<div class="stack">
			<Input
				id="ch-tag"
				label="Only books tagged"
				optional
				placeholder="e.g. sci-fi"
				bind:value={value.tag}
			/>
			<Input
				id="ch-by"
				label="Only recommended by"
				optional
				placeholder="e.g. Tyler"
				bind:value={value.referred_by}
			/>
		</div>
	{/if}

	{#if value.kind === 'checklist' && !editing}
		<fieldset class="prompts">
			<legend>Prompts</legend>
			<p class="muted hint">
				A prompt with a rule ticks itself off when a finished book matches. Otherwise you pick the
				book on the challenge's page.
			</p>
			{#each value.prompts as p, i (i)}
				<div class="prompt">
					<Input id={`pr-text-${i}`} label={`Prompt ${i + 1}`} bind:value={p.text} />
					<div class="two">
						<Select
							id={`pr-rule-${i}`}
							label="Ticks off when"
							bind:value={p.rule}
							options={[...RULES]}
						/>
						{#if p.rule === 'pages'}
							<Input id={`pr-val-${i}`} label="Pages" inputmode="numeric" bind:value={p.value} />
						{:else if p.rule === 'tag'}
							<Input id={`pr-val-${i}`} label="Tag" bind:value={p.value} />
						{:else if p.rule === 'person'}
							<Input id={`pr-val-${i}`} label="Person" bind:value={p.value} />
						{/if}
					</div>
					<Button
						size="sm"
						variant="ghost"
						label="Remove"
						onclick={() => (value.prompts = value.prompts.filter((_, j) => j !== i))}
					/>
				</div>
			{/each}
			<div class="prompt-actions">
				<Button
					size="sm"
					variant="secondary"
					label="Add a prompt"
					onclick={() =>
						(value.prompts = [...value.prompts, { text: '', rule: 'none', value: '' }])}
				/>
				{#if value.prompts.length === 0}
					<Button
						size="sm"
						variant="ghost"
						label="Use starter prompts"
						onclick={() => (value.prompts = STARTER_PROMPTS.map((p) => ({ ...p })))}
					/>
				{/if}
			</div>
		</fieldset>
	{/if}

	<Input
		id="ch-title"
		label="Name"
		bind:value={value.title}
		oninput={() => (titleEdited = true)}
		maxlength={120}
	/>

	{#if error}<Alert variant="danger">{error}</Alert>{/if}
	<Button type="submit" variant="primary" size="lg" fullWidth loading={busy} label={submitLabel} />
</form>

<style>
	.form {
		display: grid;
		gap: 1rem;
	}
	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: 0.75rem;
	}
	.stack {
		display: grid;
		gap: 1rem;
	}
	.prompts {
		display: grid;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		margin-bottom: 0.25rem;
		font-weight: 600;
	}
	.hint {
		margin: 0;
		font-size: var(--cinder-text-sm);
	}
	.prompt {
		display: grid;
		gap: 0.5rem;
		padding: 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
	}
	.prompt :global(.cinder-button) {
		justify-self: start;
	}
	.prompt-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>
