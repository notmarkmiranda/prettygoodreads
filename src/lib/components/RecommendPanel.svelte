<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import Alert from '@lostgradient/cinder/alert';
	import { createRecommendation, listRecommendationAdds, type Book } from '#lib/data.ts';
	import { settings, saveSettings } from '#lib/settings.svelte.ts';
	import { auth } from '#lib/auth.svelte.ts';
	import { cleanName, nameFromEmail } from '#lib/names.ts';

	// Recommend this book with a link, and see who added your recommendations.
	let { book }: { book: Book } = $props();

	let open = $state(false);
	let name = $state('');
	let note = $state('');
	let busy = $state(false);
	let error = $state('');
	let link = $state('');
	let copied = $state(false);
	let addedBy = $state<string[]>([]);

	$effect(() => {
		const id = book.id;
		listRecommendationAdds(id).then((names) => (addedBy = names));
	});

	function start() {
		open = true;
		link = '';
		copied = false;
		error = '';
		name = settings.display_name ?? nameFromEmail(auth.session?.user.email);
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
			link = `${location.origin}/r/${code}`;
			const text = `${fromName} recommends ${book.title}${book.author ? ` by ${book.author}` : ''}`;
			if (navigator.share) {
				try {
					await navigator.share({ title: book.title, text, url: link });
				} catch (e) {
					if ((e as Error).name !== 'AbortError') await copy();
				}
			} else await copy();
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
	{#if !open}
		<Button size="sm" variant="ghost" label="Recommend" onclick={start} />
	{:else}
		<section class="panel" aria-label="Recommend this book">
			{#if link}
				<p>
					<strong>Link ready.</strong>
					{copied ? 'Copied — paste it anywhere.' : 'Send it to anyone with a Good Pages account.'}
				</p>
				<p class="link">{link}</p>
				<div class="row">
					<Button
						size="sm"
						variant="secondary"
						label={copied ? 'Copied' : 'Copy link'}
						onclick={copy}
					/>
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
