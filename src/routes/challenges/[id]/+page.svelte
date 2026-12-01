<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import Input from '@lostgradient/cinder/input';
	import Select from '@lostgradient/cinder/select';
	import ConfirmDialog from '@lostgradient/cinder/confirm-dialog';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import ChallengeCard from '#lib/components/ChallengeCard.svelte';
	import ChallengeForm, {
		type ChallengeFormValue,
		type PromptDraft
	} from '#lib/components/ChallengeForm.svelte';
	import { loadChallengeData, type ChallengeData } from '#lib/challengeData.ts';
	import { challengeToForm, draftToPrompt, formToChallenge } from '#lib/challengeForm.ts';
	import { PROMPTS_ENABLED, progressOf, type Prompt } from '#lib/challenges.ts';
	import {
		addPrompt,
		deleteChallenge,
		deletePrompt,
		updateChallenge,
		updatePrompt
	} from '#lib/data.ts';
	import { formatDate } from '#lib/format.ts';
	import { localToday } from '#lib/progress.ts';

	const id = page.params.id as string;
	const today = localToday();

	let data = $state<ChallengeData | null>(null);
	let error = $state('');
	let busy = $state(false);
	let editing = $state<ChallengeFormValue | null>(null);
	let confirmDelete = $state(false);
	let picking = $state<string | null>(null);
	let pickValue = $state('');
	let draft = $state<PromptDraft>({ text: '', rule: 'none', value: '' });

	async function load() {
		try {
			data = await loadChallengeData();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	load();

	const challenge = $derived(
		data?.challenges.find((c) => c.id === id && (PROMPTS_ENABLED || c.kind !== 'checklist')) ?? null
	);
	const prompts = $derived(data?.prompts.filter((p) => p.challenge_id === id) ?? []);
	const progress = $derived(
		data && challenge ? progressOf(challenge, data.books, data.days, prompts, today) : null
	);
	// Books you can pick for a prompt: finished in the challenge's period, newest first.
	const pickable = $derived(
		data && challenge
			? data.books
					.filter(
						(b) =>
							b.status === 'finished' &&
							!!b.finished_on &&
							b.finished_on >= challenge.starts_on &&
							b.finished_on <= challenge.ends_on
					)
					.sort((a, b) => b.finished_on!.localeCompare(a.finished_on!))
			: []
	);

	async function run(fn: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await fn();
			await load();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}

	const saveEdit = (v: ChallengeFormValue) =>
		run(async () => {
			const { kind: _kind, ...patch } = formToChallenge(v);
			await updateChallenge(id, patch);
			editing = null;
		});

	const remove = () =>
		run(async () => {
			await deleteChallenge(id);
			await goto('/challenges', { replace: true });
		});

	const pick = (p: Prompt) =>
		run(async () => {
			await updatePrompt(p.id, { book_id: pickValue || null });
			picking = null;
		});

	const addDraft = () =>
		run(async () => {
			if (!draft.text.trim()) throw new Error('Write the prompt first.');
			if (draft.rule === 'pages' && !(Number(draft.value) > 0)) throw new Error('How many pages?');
			if ((draft.rule === 'tag' || draft.rule === 'person') && !draft.value.trim())
				throw new Error('Fill in the rule.');
			await addPrompt(id, draftToPrompt(draft), prompts.length);
			draft = { text: '', rule: 'none', value: '' };
		});

	const ruleText = (p: Prompt) =>
		p.rule_min_pages
			? `Ticks off: over ${p.rule_min_pages} pages`
			: p.rule_tag
				? `Ticks off: tagged #${p.rule_tag}`
				: p.rule_referred_by
					? `Ticks off: recommended by ${p.rule_referred_by}`
					: null;
</script>

<a class="back" href="/challenges">← Challenges</a>

{#if error}<Alert variant="danger">{error}</Alert>{/if}

{#if !data}
	<div class="loading"><Spinner label="Loading challenge" /></div>
{:else if !challenge || !progress}
	<p class="muted">This challenge doesn't exist any more.</p>
{:else if editing}
	<h1 class="page-title">Edit challenge</h1>
	<ChallengeForm
		bind:value={editing}
		editing
		submitLabel="Save changes"
		{busy}
		onsubmit={saveEdit}
	/>
	<Button variant="ghost" fullWidth label="Cancel" onclick={() => (editing = null)} />
{:else}
	<h1 class="page-title">{challenge.title}</h1>
	<ChallengeCard {challenge} {progress} link={false} />

	{#if challenge.kind === 'books'}
		<h2>Books counted</h2>
		{#if progress.books.length === 0}
			<p class="muted">
				Finished books {challenge.tag ? `tagged #${challenge.tag} ` : ''}{challenge.referred_by
					? `recommended by ${challenge.referred_by} `
					: ''}appear here.
			</p>
		{:else}
			<ul class="books">
				{#each progress.books as b (b.id)}
					<li>
						<a href={`/book/${b.id}`}>{b.title}</a>
						<span class="muted">{formatDate(b.finished_on)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if challenge.kind === 'pages'}
		<p class="muted note">
			Counts pages from your logs in this period, plus the whole page count of books finished in it
			without logs.
		</p>
	{:else}
		<h2>Prompts</h2>
		<p class="muted note">
			Read one book for each prompt. Prompts with a rule tick off on their own when a finished book
			matches; for the others, tap <strong>Pick a book</strong> once you've finished one that fits.
		</p>
		<ul class="prompts">
			{#each progress.prompts as r (r.prompt.id)}
				<li class:met={!!r.book}>
					<span class="check" aria-hidden="true">{r.book ? '✓' : ''}</span>
					<div class="body">
						<strong>{r.prompt.text}</strong>
						{#if r.book}
							<span class="muted small">
								<a href={`/book/${r.book.id}`}>{r.book.title}</a>
								· {r.how === 'rule' ? 'matched automatically' : 'your pick'}
							</span>
						{:else if r.pending}
							<span class="muted small">
								Picked <a href={`/book/${r.pending.id}`}>{r.pending.title}</a> · counts once it's finished
								in this period
							</span>
						{/if}
						{#if ruleText(r.prompt)}<span class="muted small">{ruleText(r.prompt)}</span>{/if}

						{#if picking === r.prompt.id}
							<div class="pick">
								<Select
									id={`pick-${r.prompt.id}`}
									label="Book"
									bind:value={pickValue}
									options={[
										{ value: '', label: 'No book' },
										...pickable.map((b) => ({
											value: b.id,
											label: `${b.title} (${formatDate(b.finished_on)})`
										}))
									]}
								/>
								<div class="row">
									<Button
										size="sm"
										variant="primary"
										label="Save"
										loading={busy}
										onclick={() => pick(r.prompt)}
									/>
									<Button
										size="sm"
										variant="ghost"
										label="Cancel"
										onclick={() => (picking = null)}
									/>
								</div>
							</div>
						{:else}
							<div class="row write-only">
								<Button
									size="sm"
									variant="ghost"
									label={r.prompt.book_id ? 'Change book' : 'Pick a book'}
									onclick={() => {
										picking = r.prompt.id;
										pickValue = r.prompt.book_id ?? '';
									}}
								/>
								<Button
									size="sm"
									variant="ghost-danger"
									label="Remove"
									onclick={() => run(() => deletePrompt(r.prompt.id))}
								/>
							</div>
						{/if}
					</div>
				</li>
			{/each}
		</ul>

		<form
			class="add write-only"
			onsubmit={(e) => {
				e.preventDefault();
				addDraft();
			}}
		>
			<Input id="new-prompt" label="Add a prompt" bind:value={draft.text} />
			<div class="two">
				<Select
					id="new-rule"
					label="Ticks off when"
					bind:value={draft.rule}
					options={[
						{ value: 'none', label: 'I pick the book' },
						{ value: 'pages', label: 'Over N pages' },
						{ value: 'tag', label: 'Has tag' },
						{ value: 'person', label: 'Recommended by' }
					]}
				/>
				{#if draft.rule !== 'none'}
					<Input
						id="new-rule-value"
						label={draft.rule === 'pages' ? 'Pages' : draft.rule === 'tag' ? 'Tag' : 'Person'}
						bind:value={draft.value}
					/>
				{/if}
			</div>
			<Button type="submit" size="sm" variant="secondary" label="Add prompt" loading={busy} />
		</form>
	{/if}

	<div class="actions write-only">
		<Button
			variant="secondary"
			label="Edit"
			onclick={() => (editing = challengeToForm(challenge, today))}
		/>
		<Button variant="soft-danger" label="Delete challenge" onclick={() => (confirmDelete = true)} />
	</div>
{/if}

<ConfirmDialog
	open={confirmDelete}
	title="Delete this challenge?"
	description="Your books and logs stay; only the challenge goes."
	confirmLabel="Delete"
	destructive
	onConfirm={() => {
		confirmDelete = false;
		remove();
	}}
	onCancel={() => (confirmDelete = false)}
/>

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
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
	.note {
		margin: 1rem 0;
		font-size: var(--cinder-text-sm);
	}
	.books,
	.prompts {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.books li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.625rem 0;
		border-bottom: 1px solid var(--cinder-border-faint);
	}
	.books a,
	.prompts a {
		color: inherit;
	}
	.prompts li {
		display: flex;
		gap: 0.75rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--cinder-border-faint);
	}
	.check {
		flex: none;
		display: grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border: 1.5px solid var(--cinder-border-muted);
		border-radius: 50%;
		font-size: 0.85rem;
	}
	.met .check {
		border-color: var(--cinder-status-success-text);
		background: var(--cinder-status-success-background);
		color: var(--cinder-status-success-text);
	}
	.body {
		display: grid;
		gap: 0.25rem;
		min-width: 0;
		flex: 1;
	}
	.small {
		font-size: var(--cinder-text-sm);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}
	.row > :global(*) {
		flex-shrink: 0;
	}
	.pick {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.25rem;
	}
	.add {
		display: grid;
		gap: 0.75rem;
		margin-top: 1rem;
		padding: 1rem;
		border: 1px dashed var(--cinder-border-muted);
		border-radius: 0.75rem;
	}
	.add :global(.cinder-button) {
		justify-self: start;
	}
	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: 0.75rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1.5rem;
	}
	.actions > :global(*) {
		flex-shrink: 0;
	}
</style>
