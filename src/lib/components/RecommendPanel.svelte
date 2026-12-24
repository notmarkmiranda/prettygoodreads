<script lang="ts">
	import { shareOrigin } from '#lib/config.ts';
	import { untrack } from 'svelte';
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import Alert from '@lostgradient/cinder/alert';
	import {
		createRecommendation,
		latestRecommendation,
		listRecommendationAdds,
		type Book
	} from '#lib/data.ts';
	import { settings, saveSettings } from '#lib/settings.svelte.ts';
	import { auth } from '#lib/auth.svelte.ts';
	import { cleanName, nameFromEmail } from '#lib/names.ts';

	// Recommend this book with a link, and see who added your recommendations.
	// `open` is controlled by the Recommend button in the book page's actions.
	let { book, open = $bindable(false) }: { book: Book; open?: boolean } = $props();
	let name = $state('');
	let note = $state('');
	let busy = $state(false);
	let error = $state('');
	let link = $state('');
	let copied = $state(false);
	let loading = $state(false);
	// The link came from an earlier share of this book, not a new one.
	let reused = $state(false);
	let savedNote = $state<string | null>(null);
	let addedBy = $state<string[]>([]);

	$effect(() => {
		const id = book.id;
		listRecommendationAdds(id).then((names) => (addedBy = names));
	});

	// Each time the panel opens, start fresh.
	// (untrack: saving your name during a share must not reset the panel.)
	$effect(() => {
		if (open) untrack(start);
	});

	// Recommending a book again reuses its last link (same page, same adds).
	async function start() {
		link = '';
		copied = false;
		error = '';
		reused = false;
		note = '';
		name = settings.display_name ?? nameFromEmail(auth.session?.user.email);
		loading = true;
		try {
			const prev = await latestRecommendation(book.id);
			if (prev && open) {
				link = linkFor(prev.code);
				savedNote = prev.note;
				reused = true;
			}
		} catch {
			// no earlier link to show; make a new one
		} finally {
			loading = false;
		}
	}

	const linkFor = (code: string) => `${shareOrigin()}/r/${code}`;
	const shareText = (fromName: string) =>
		`${fromName} recommends ${book.title}${book.author ? ` by ${book.author}` : ''}`;

	async function send(fromName: string) {
		if (navigator.share) {
			try {
				await navigator.share({ title: book.title, text: shareText(fromName), url: link });
			} catch (e) {
				if ((e as Error).name !== 'AbortError') await copy();
			}
		} else await copy();
	}

	// Write a different note: that needs a new link (the old one keeps its note).
	function fresh() {
		link = '';
		copied = false;
		reused = false;
		note = savedNote ?? '';
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(link);
			copied = true;
		} catch {
			copied = false; // the link is shown, so it can be copied by hand
		}
	}

	async function share() {
		busy = true;
		error = '';
		try {
			const fromName = settings.display_name ?? cleanName(name);
			if (!fromName) throw new Error('Add your name first.');
			if (!settings.display_name) await saveSettings({ display_name: fromName });
			const code = await createRecommendation(book, fromName, note);
			link = linkFor(code);
			savedNote = note.trim() || null;
			await send(fromName);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

{#if addedBy.length}
	<p class="added muted">Recommended · added by {addedBy.join(', ')}</p>
{/if}

<div class="write-only">
	{#if open}
		<section class="panel" aria-label="Recommend this book">
			{#if loading}
				<p class="muted">Checking for an earlier link…</p>
			{:else if link}
				<p>
					<strong>{reused ? 'Your link for this book.' : 'Link ready.'}</strong>
					{copied ? 'Copied — paste it anywhere.' : 'Send it to anyone with a Good Pages account.'}
				</p>
				<p class="link">{link}</p>
				{#if reused && savedNote}<p class="saved-note">“{savedNote}”</p>{/if}
				<div class="row">
					{#if reused}
						<Button
							size="sm"
							variant="primary"
							label="Share link"
							onclick={() => send(settings.display_name ?? cleanName(name) ?? '')}
						/>
					{/if}
					<Button
						size="sm"
						variant="secondary"
						label={copied ? 'Copied' : 'Copy link'}
						onclick={copy}
					/>
					{#if reused}
						<Button size="sm" variant="ghost" label="New note" onclick={fresh} />
					{/if}
					<Button size="sm" variant="ghost" label="Done" onclick={() => (open = false)} />
				</div>
			{:else}
				{#if !settings.display_name}
					<Input
						id="rec-name"
						label="Your name"
						description="Shown as “Recommended by”. You can change it in Settings."
						maxlength={60}
						bind:value={name}
					/>
				{/if}
				<Input
					id="rec-note"
					label="Note"
					optional
					placeholder="Why they'll like it"
					maxlength={500}
					bind:value={note}
				/>
				{#if error}<Alert variant="danger">{error}</Alert>{/if}
				<div class="row">
					<Button size="sm" variant="primary" label="Share link" loading={busy} onclick={share} />
					<Button size="sm" variant="ghost" label="Cancel" onclick={() => (open = false)} />
				</div>
			{/if}
		</section>
	{/if}
</div>

<style>
	.added {
		margin: 0 0 0.5rem;
		font-size: var(--cinder-text-sm);
	}
	.panel {
		display: grid;
		gap: 0.75rem;
		margin: 0.5rem 0 1rem;
		padding: 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
	}
	.panel p {
		margin: 0;
	}
	.saved-note {
		font-size: var(--cinder-text-sm);
		font-style: italic;
	}
	.link {
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.row > :global(*) {
		flex-shrink: 0;
	}
</style>
