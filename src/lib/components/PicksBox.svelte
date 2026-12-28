<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import SearchPlaceholder from './SearchPlaceholder.svelte';
	import PicksProgress from './PicksProgress.svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import {
		addPick,
		dismissPicks,
		picks,
		picksAvailable,
		reactToSet,
		skipPick
	} from '#lib/picksFlow.svelte.ts';
	import type { SavedPick } from '#lib/picks.ts';
	import type { Book } from '#lib/data.ts';

	// The current set of next-book picks (Home, Add book, after a finish). Shows
	// nothing when AI is off, during View as, or when every pick is answered.
	// Agent text is rendered as plain text, never HTML.
	interface Props {
		heading?: string;
		/** Home: an X that hides the box until the next new set. */
		dismissible?: boolean;
		/** Show the agent's line back (Ask). */
		showMessage?: boolean;
		/** After Add to Up next, e.g. to refresh the shelf. */
		onadded?: (book: Book) => void;
	}
	let {
		heading = 'Picks for you',
		dismissible = false,
		showMessage = false,
		onadded
	}: Props = $props();

	let busy = $state<string | null>(null);
	let error = $state('');
	let added = $state<Book | null>(null);

	async function act(pick: SavedPick, what: 'add' | 'skip') {
		busy = `${pick.id}:${what}`;
		error = '';
		try {
			if (what === 'add') {
				added = await addPick(pick);
				onadded?.(added);
			} else await skipPick(pick);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = null;
		}
	}

	async function react(r: 'up' | 'down') {
		error = '';
		try {
			await reactToSet(r);
		} catch (e) {
			error = (e as Error).message;
		}
	}
	const reaction = $derived(picks.shown[0]?.set_reaction ?? null);

	async function dismiss() {
		error = '';
		try {
			await dismissPicks();
		} catch (e) {
			error = (e as Error).message;
		}
	}

	// The steps that made the set on show (this session only).
	const stepsForSet = $derived(
		!!picks.progressSetId &&
			picks.shown[0]?.set_id === picks.progressSetId &&
			picks.progress.length > 0
	);

	const details = (p: SavedPick) =>
		[p.author, p.total_pages ? `${p.total_pages} pages` : null].filter(Boolean).join(' · ');
	const visible = $derived(
		picksAvailable() &&
			(picks.loading ||
				picks.shown.length > 0 ||
				!!error ||
				(showMessage && (!!picks.message || !!picks.error)))
	);
</script>

{#if visible}
	<section class="picks write-only" aria-labelledby="picks-heading" aria-busy={picks.loading}>
		<div class="head">
			<h2 id="picks-heading">{heading}</h2>
			{#if dismissible && picks.shown.length && !picks.loading}
				<button type="button" class="x" aria-label="Hide these picks" onclick={dismiss}>×</button>
			{/if}
		</div>

		{#if showMessage && picks.message && !picks.loading}
			<p class="message">{picks.message}</p>
		{/if}

		{#if picks.loading}
			<SearchPlaceholder
				rows={picks.progress.length ? 1 : 3}
				label="Finding picks… This takes a minute or two; you can keep using the app."
			/>
			<PicksProgress
				events={picks.progress}
				reasoning={picks.reasoning}
				running
				isAdmin={settings.isAdmin}
			/>
		{:else}
			<ol>
				{#each picks.shown as p (p.id)}
					<li class="pick">
						{#if p.cover_url}
							<img class="cover" src={p.cover_url} alt="" loading="lazy" />
						{:else}
							<span class="cover" aria-hidden="true"></span>
						{/if}
						<div class="body">
							<strong class="title">{p.title}</strong>
							{#if details(p)}<span class="muted small">{details(p)}</span>{/if}
							{#if p.from_up_next && p.book_id}<span class="tag">On your Up next</span>{/if}
							<p class="reason">{p.reason}</p>
							{#if p.pace_note}<p class="muted small pace">{p.pace_note}</p>{/if}
							<div class="actions">
								{#if p.from_up_next && p.book_id}
									<Button
										size="sm"
										variant="secondary"
										href={`/book/${p.book_id}/start`}
										label="Start reading"
									/>
								{:else}
									<Button
										size="sm"
										variant="secondary"
										label="Add to Up next"
										loading={busy === `${p.id}:add`}
										disabled={!!busy}
										onclick={() => act(p, 'add')}
									/>
								{/if}
								<Button
									size="sm"
									variant="ghost"
									label="Skip"
									loading={busy === `${p.id}:skip`}
									disabled={!!busy}
									onclick={() => act(p, 'skip')}
								/>
							</div>
						</div>
					</li>
				{/each}
			</ol>
		{/if}

		{#if stepsForSet && !picks.loading}
			<PicksProgress
				events={picks.progress}
				reasoning={picks.reasoning}
				running={false}
				isAdmin={settings.isAdmin}
			/>
		{/if}

		{#if picks.shown.length && !picks.loading}
			<div class="thumbs" role="group" aria-label="Rate these picks">
				<span class="muted small">Good picks?</span>
				<button
					type="button"
					class:on={reaction === 'up'}
					aria-pressed={reaction === 'up'}
					aria-label="Good picks"
					onclick={() => react('up')}
				>
					👍
				</button>
				<button
					type="button"
					class:on={reaction === 'down'}
					aria-pressed={reaction === 'down'}
					aria-label="Not good picks"
					onclick={() => react('down')}
				>
					👎
				</button>
			</div>
		{/if}

		{#if added && picks.shown.length}
			<p class="muted small added">
				Added <a href={`/book/${added.id}`}>{added.title}</a> to the bottom of Up next.
			</p>
		{/if}
		{#if error || (showMessage && picks.error)}
			<Alert variant="warning">{error || picks.error}</Alert>
		{/if}
	</section>
{/if}

<style>
	.thumbs {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.thumbs button {
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		background: none;
		font-size: 1.1rem;
		cursor: pointer;
	}
	.thumbs button.on {
		border-color: var(--cinder-accent-solid);
		background: var(--cinder-accent-background);
	}
	.thumbs button:focus-visible {
		outline: 2px solid var(--cinder-accent-solid);
		outline-offset: 2px;
	}
	.picks {
		display: grid;
		gap: 0.5rem;
		margin-top: 2rem;
		padding: 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	.x {
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		margin: -0.75rem -0.75rem -0.75rem 0;
		border: 0;
		border-radius: 999px;
		background: none;
		color: var(--cinder-text-muted);
		font-size: 1.5rem;
		line-height: 1;
		cursor: pointer;
	}
	.x:hover,
	.x:focus-visible {
		background: var(--cinder-surface-hover);
		color: var(--cinder-text-default);
	}
	.message {
		margin: 0;
		font-weight: 600;
	}
	ol {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.pick {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
		padding: 0.75rem 0;
	}
	.pick + .pick {
		border-top: 1px solid var(--cinder-border-faint);
	}
	.cover {
		flex: none;
		width: 3rem;
		height: 4.5rem;
		border-radius: 0.25rem;
		object-fit: cover;
		background: var(--cinder-surface-inset);
	}
	.body {
		display: grid;
		gap: 0.125rem;
		min-width: 0;
	}
	.title {
		overflow-wrap: anywhere;
	}
	.small {
		font-size: var(--cinder-text-sm);
	}
	.tag {
		justify-self: start;
		padding: 0.0625rem 0.5rem;
		border-radius: 999px;
		background: var(--cinder-accent-background);
		color: var(--cinder-accent-text);
		font-size: var(--cinder-text-xs);
		font-weight: 600;
	}
	.reason {
		margin: 0.25rem 0 0;
		overflow-wrap: anywhere;
	}
	.pace {
		margin: 0;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.added {
		margin: 0;
	}
	.added a {
		color: var(--cinder-accent-text);
	}
</style>
