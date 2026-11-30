<script lang="ts">
	import SearchField from '@lostgradient/cinder/search-field';
	import NumberInput from '@lostgradient/cinder/number-input';
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { tick } from 'svelte';
	import UpNextRow from '#lib/components/UpNextRow.svelte';
	import { listBooks, placeUpNext, type Book } from '#lib/data.ts';
	import { arrangeUpNext, rankForPosition } from '#lib/holds.ts';
	import { fuzzyFilter } from '#lib/fuzzy.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { offerUndo, undo } from '#lib/undo.svelte.ts';

	let books = $state<Book[] | null>(null);
	let error = $state('');
	let query = $state('');
	let selectedId = $state<string | null>(null);
	let target = $state<number | null>(null);
	let reordering = $state(false);
	let busy = $state(false);
	let highlightId = $state<string | null>(null);

	async function load() {
		try {
			books = (await listBooks()).filter((b) => b.status === 'up_next');
		} catch (e) {
			error = (e as Error).message;
		}
	}
	load();

	// Reload after an undo.
	let seenVersion = undo.version;
	$effect(() => {
		if (undo.version !== seenVersion) {
			seenVersion = undo.version;
			load();
		}
	});

	const arranged = $derived(arrangeUpNext(books ?? [], settings.library_holds));
	const queue = $derived(arranged.queue);
	const matches = $derived(
		query.trim()
			? fuzzyFilter(books ?? [], query, (b) => `${b.title} ${b.author ?? ''}`).slice(0, 6)
			: []
	);
	const selected = $derived(books?.find((b) => b.id === selectedId) ?? null);
	const selectedPos = $derived(selected ? queue.findIndex((b) => b.id === selected.id) + 1 : 0);
	const selectedIsPinned = $derived(selected !== null && selectedPos === 0);

	function select(b: Book) {
		selectedId = b.id;
		target = null;
		query = '';
	}

	/** Move a queue book to position k (1-based); offers undo. */
	async function moveTo(id: string, k: number) {
		const book = queue.find((b) => b.id === id);
		if (!book || busy) return;
		const rank = rankForPosition(queue, id, k);
		if (rank === null) return;
		const oldRank = book.up_next_rank;
		const landed = Math.min(Math.max(Math.round(k), 1), queue.length);
		busy = true;
		error = '';
		try {
			await placeUpNext(id, rank);
			await load();
			offerUndo(`Moved to #${landed} · ${book.title}`, () => placeUpNext(id, oldRank));
			flash(id);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}

	async function flash(id: string) {
		highlightId = id;
		await tick();
		document
			.querySelector(`[data-book="${id}"]`)
			?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		setTimeout(() => {
			if (highlightId === id) highlightId = null;
		}, 1500);
	}

	async function applyMove(k: number) {
		if (!selected) return;
		await moveTo(selected.id, k);
		selectedId = null;
	}
</script>

<div class="bar">
	<h1 class="page-title">Up next</h1>
	<a class="add" href="/add?to=up-next">+ Add</a>
</div>

{#if error}<Alert variant="danger">{error}</Alert>{/if}

{#if books === null && !error}
	<Spinner label="Loading Up next" />
{:else if books && books.length === 0}
	<p class="muted">Nothing queued yet.</p>
{:else if books}
	<!-- Find a book, then move it -->
	<div class="finder write-only">
		<SearchField
			id="find"
			aria-label="Find a book on your shelf"
			placeholder="Find a book to move"
			value={query}
			onValueChange={(v) => (query = v)}
		/>
		{#if query.trim()}
			{#if matches.length === 0}
				<p class="muted">No match on your shelf.</p>
			{:else}
				<ul class="matches">
					{#each matches as b (b.id)}
						{@const pos = queue.findIndex((q) => q.id === b.id) + 1}
						<li>
							<button type="button" onclick={() => select(b)}>
								<span class="m-title">{b.title}</span>
								<span class="muted">{pos ? `#${pos}` : 'Ready'}</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</div>

	{#if selected}
		<section class="mover write-only" aria-label={`Move ${selected.title}`}>
			<p class="m-head">
				<strong>{selected.title}</strong>
				<span class="muted">
					{selectedIsPinned ? 'Ready to borrow (pinned)' : `now #${selectedPos}`}
				</span>
			</p>
			{#if selectedIsPinned}
				<p class="muted">Ready holds stay pinned at the top until you start or remove them.</p>
				<div class="m-actions">
					<Button href={`/book/${selected.id}/start`} variant="primary" label="Start reading" />
					<Button variant="ghost" label="Close" onclick={() => (selectedId = null)} />
				</div>
			{:else}
				<div class="m-row">
					<NumberInput
						id="move-to"
						label="Move to #"
						commitWhileTyping
						min={1}
						value={target}
						onValueChange={(v) => (target = v)}
						inputmode="numeric"
					/>
					<Button
						variant="primary"
						label="Move"
						loading={busy}
						disabled={!target || target < 1}
						onclick={() => applyMove(target!)}
					/>
				</div>
				<div class="m-actions">
					<Button variant="secondary" label="Top" disabled={busy} onclick={() => applyMove(1)} />
					<Button
						variant="secondary"
						label="Bottom"
						disabled={busy}
						onclick={() => applyMove(queue.length)}
					/>
					<Button variant="ghost" label="Cancel" onclick={() => (selectedId = null)} />
				</div>
				{#if target && target > queue.length}
					<p class="muted">There are {queue.length}; it'll go to the bottom.</p>
				{/if}
			{/if}
		</section>
	{/if}

	{#if arranged.ready.length}
		<h2 class="group">Ready to borrow</h2>
		<ul>
			{#each arranged.ready as book (book.id)}
				<UpNextRow {book} />
			{/each}
		</ul>
	{/if}

	<div class="group-bar">
		<h2 class="group">Your order</h2>
		<span class="write-only">
			<Button
				size="sm"
				variant={reordering ? 'primary' : 'ghost'}
				label={reordering ? 'Done' : 'Reorder'}
				onclick={() => (reordering = !reordering)}
			/>
		</span>
	</div>
	<ul>
		{#each queue as book, i (book.id)}
			{#if reordering}
				<UpNextRow {book} number={i + 1} highlight={highlightId === book.id}>
					{#snippet actions()}
						<span class="arrows">
							<button
								type="button"
								aria-label={`Move ${book.title} up`}
								disabled={i === 0 || busy}
								onclick={() => moveTo(book.id, i)}
							>
								↑
							</button>
							<button
								type="button"
								aria-label={`Move ${book.title} down`}
								disabled={i === queue.length - 1 || busy}
								onclick={() => moveTo(book.id, i + 2)}
							>
								↓
							</button>
						</span>
					{/snippet}
				</UpNextRow>
			{:else}
				<UpNextRow {book} number={i + 1} highlight={highlightId === book.id} />
			{/if}
		{/each}
	</ul>
{/if}

<style>
	.bar {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.add {
		color: var(--cinder-accent-text);
		font-weight: 600;
		text-decoration: none;
	}
	.finder {
		display: grid;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}
	.finder p {
		margin: 0;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.matches button {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		width: 100%;
		min-height: 2.75rem;
		padding: 0.5rem 0.75rem;
		border: 0;
		border-radius: 0.5rem;
		background: var(--cinder-surface-raised);
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
		margin-bottom: 0.25rem;
	}
	.matches button:hover,
	.matches button:focus-visible {
		background: var(--cinder-surface-hover);
	}
	.m-title {
		font-weight: 600;
	}
	.mover {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1.25rem;
		padding: 1rem;
		border-radius: 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		background: var(--cinder-surface-raised);
	}
	.mover p {
		margin: 0;
	}
	.m-head {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}
	.m-row {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.5rem;
		align-items: end;
	}
	.m-actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	/* Wrap whole buttons onto the next line rather than squeezing their labels. */
	.m-actions > :global(*) {
		flex-shrink: 0;
	}
	.group {
		margin: 1.25rem 0 0.25rem;
		font-size: var(--cinder-text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--cinder-text-muted);
	}
	.group-bar {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.arrows {
		display: flex;
		gap: 0.25rem;
	}
	.arrows button {
		width: 2.75rem;
		height: 2.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.5rem;
		background: var(--cinder-surface-raised);
		color: inherit;
		font-size: 1.1rem;
		cursor: pointer;
	}
	.arrows button:disabled {
		opacity: 0.35;
		cursor: default;
	}
</style>
