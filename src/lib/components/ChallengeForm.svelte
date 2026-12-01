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
	import { PROMPTS_ENABLED, defaultTitle, monthPeriod, yearPeriod } from '#lib/challenges.ts';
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

	// Prompts: starters are ticked on and off; your own are added below them.
	const isStarter = (p: PromptDraft) => STARTER_PROMPTS.some((s) => s.text === p.text);
	const custom = $derived(value.prompts.filter((p) => !isStarter(p)));
	function toggleStarter(sp: PromptDraft) {
		value.prompts = value.prompts.some((p) => p.text === sp.text)
			? value.prompts.filter((p) => p.text !== sp.text)
			: [...value.prompts, { ...sp }];
	}
	let own = $state<PromptDraft>({ text: '', rule: 'none', value: '' });
	let showRule = $state(false);
	let ownError = $state('');
	function addOwn() {
		ownError = '';
		const text = own.text.trim();
		if (!text) return (ownError = 'Write the prompt first.');
		if (value.prompts.some((p) => p.text.toLowerCase() === text.toLowerCase()))
			return (ownError = 'You already have that prompt.');
		if (own.rule === 'pages' && !(Number(own.value) > 0)) return (ownError = 'How many pages?');
		if ((own.rule === 'tag' || own.rule === 'person') && !own.value.trim())
			return (ownError = 'Fill in the rule, or set it back to "I pick the book".');
		value.prompts = [...value.prompts, { ...own, text }];
		own = { text: '', rule: 'none', value: '' };
		showRule = false;
	}
	const ruleSummary = (p: PromptDraft) =>
		p.rule === 'pages'
			? `ticks off: over ${p.value} pages`
			: p.rule === 'tag'
				? `ticks off: tagged #${p.value.trim().toLowerCase()}`
				: `ticks off: recommended by ${p.value.trim()}`;

	function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!value.starts_on || !value.ends_on || value.ends_on < value.starts_on)
			return (error = 'Pick a start date and an end date after it.');
		if (value.kind !== 'checklist' && !(value.target && value.target >= 1))
			return (error = value.kind === 'pages' ? 'How many pages?' : 'How many books?');
		if (value.kind === 'checklist' && !editing) {
			value.prompts = value.prompts.filter((p) => p.text.trim());
			if (!value.prompts.length) return (error = 'Tick at least one prompt, or add your own.');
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
			{#if PROMPTS_ENABLED}<Segment value="checklist">Prompts</Segment>{/if}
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
			<legend>Your prompts</legend>
			<p class="muted hint">
				A prompts challenge is a reading checklist: each prompt is <strong>
					one book to read
				</strong>. You finish the challenge by reading a book for every prompt you keep. Tick the
				ones you want below, or write your own.
			</p>

			<ul class="starters" aria-label="Starter prompts">
				{#each STARTER_PROMPTS as sp (sp.text)}
					{@const on = value.prompts.some((p) => p.text === sp.text)}
					<li>
						<label class="tick">
							<input type="checkbox" checked={on} onchange={() => toggleStarter(sp)} />
							<span>{sp.text}</span>
							{#if sp.rule !== 'none'}<span class="auto">ticks off automatically</span>{/if}
						</label>
					</li>
				{/each}
			</ul>

			{#if custom.length}
				<ul class="custom" aria-label="Your own prompts">
					{#each custom as p (p.text)}
						<li>
							<span class="text">{p.text}</span>
							{#if p.rule !== 'none'}<span class="auto">{ruleSummary(p)}</span>{/if}
							<button
								type="button"
								class="remove"
								aria-label={`Remove ${p.text}`}
								onclick={() => (value.prompts = value.prompts.filter((x) => x !== p))}
							>
								×
							</button>
						</li>
					{/each}
				</ul>
			{/if}

			<div class="own">
				<Input
					id="pr-own"
					label="Add your own prompt"
					placeholder="e.g. A book set in Japan"
					bind:value={own.text}
				/>
				{#if showRule}
					<div class="two">
						<Select
							id="pr-own-rule"
							label="Ticks off when"
							bind:value={own.rule}
							options={[...RULES]}
						/>
						{#if own.rule !== 'none'}
							<Input
								id="pr-own-val"
								label={own.rule === 'pages' ? 'Pages' : own.rule === 'tag' ? 'Tag' : 'Person'}
								inputmode={own.rule === 'pages' ? 'numeric' : undefined}
								bind:value={own.value}
							/>
						{/if}
					</div>
				{/if}
				<div class="prompt-actions">
					<Button size="sm" variant="secondary" label="Add prompt" onclick={addOwn} />
					{#if !showRule}
						<Button
							size="sm"
							variant="ghost"
							label="Add a rule (optional)"
							onclick={() => (showRule = true)}
						/>
					{/if}
				</div>
				{#if ownError}<p class="warn">{ownError}</p>{/if}
			</div>

			<p class="count" aria-live="polite">
				{value.prompts.length === 0
					? 'No prompts yet.'
					: `${value.prompts.length} ${value.prompts.length === 1 ? 'prompt' : 'prompts'} · read one book for each`}
			</p>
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
	.starters,
	.custom {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
	}
	.starters li + li,
	.custom li + li {
		border-top: 1px solid var(--cinder-border-faint);
	}
	.tick {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.625rem;
		padding: 0.625rem 0.75rem;
		cursor: pointer;
	}
	.tick input {
		width: 1.15rem;
		height: 1.15rem;
		accent-color: var(--cinder-accent-solid);
	}
	.auto {
		width: 100%;
		padding-left: 1.8rem;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-xs);
	}
	.custom li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.5rem;
		padding: 0.625rem 0.75rem;
	}
	.custom .text {
		flex: 1;
	}
	.custom .auto {
		order: 3;
		padding-left: 0;
	}
	.remove {
		padding: 0 0.375rem;
		border: 0;
		background: none;
		color: var(--cinder-text-muted);
		font-size: 1.25rem;
		line-height: 1;
		cursor: pointer;
	}
	.own {
		display: grid;
		gap: 0.5rem;
	}
	.warn {
		margin: 0;
		color: var(--cinder-status-warning-text);
		font-size: var(--cinder-text-sm);
	}
	.count {
		margin: 0;
		font-weight: 600;
	}
	.prompt-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>
