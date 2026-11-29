<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Progress from '@lostgradient/cinder/progress';
	import Spinner from '@lostgradient/cinder/spinner';
	import Checkbox from '@lostgradient/cinder/checkbox';
	import { onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { listBooks, updateBook, type Book } from '#lib/data.ts';
	import { searchByIsbn, searchByTitleAuthor } from '#lib/openlibrary.ts';
	import { matchPatch, pickMatch } from '#lib/matching.ts';

	// Matches books without a cover to Open Library, one at a time, about one
	// request per second so Open Library isn't flooded. Only confident matches are
	// saved; everything else is listed for Find cover. Resumable: each book is
	// marked as checked, so a rerun picks up where it stopped.
	const PACE_MS = 1100;
	const isbnsAdded = Number(page.url.searchParams.get('isbns') ?? 0);

	let books = $state<Book[] | null>(null);
	let error = $state('');
	let running = $state(false);
	let retrySkipped = $state(false);
	let done = $state(0);
	let matched = $state(0);
	let noCover = $state(0);
	let skipped = $state<{ id: string; title: string }[]>([]);
	let recent = $state<{ title: string; ok: boolean }[]>([]);
	let stopRequested = false;
	let wakeLock: { release: () => Promise<void> } | null = null;

	listBooks()
		.then((b) => (books = b))
		.catch((e) => (error = (e as Error).message));

	const queue = $derived(
		(books ?? []).filter((b) => !b.cover_url && (retrySkipped || !b.ol_checked_at))
	);
	const alreadyTried = $derived(
		(books ?? []).filter((b) => !b.cover_url && b.ol_checked_at).length
	);
	const total = $derived(queue.length + done);

	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

	/** One Open Library call, retried once after a pause if it's rate-limited or down. */
	async function lookup<T>(fn: () => Promise<T>): Promise<T> {
		try {
			return await fn();
		} catch {
			await sleep(10_000);
			return fn();
		}
	}

	async function run() {
		if (running || !books) return;
		running = true;
		stopRequested = false;
		error = '';
		try {
			wakeLock = await (navigator as any).wakeLock?.request('screen');
		} catch {
			/* not supported; fine */
		}
		const work = [...queue];
		try {
			for (const b of work) {
				if (stopRequested) break;
				let match = null;
				if (b.isbn) {
					match = pickMatch(b, await lookup(() => searchByIsbn(b.isbn!)), true);
					await sleep(PACE_MS);
				}
				if (!match) {
					match = pickMatch(b, await lookup(() => searchByTitleAuthor(b.title, b.author)), false);
					await sleep(PACE_MS);
				}
				const patch = matchPatch(b, match, new Date().toISOString());
				await updateBook(b.id, patch);
				Object.assign(b, patch);
				// Keep the shared list in step so the queue shrinks.
				const i = books.findIndex((x) => x.id === b.id);
				if (i >= 0) books[i] = { ...books[i], ...patch };

				done++;
				if (patch.cover_url) matched++;
				else if (match) noCover++;
				else skipped = [...skipped, { id: b.id, title: b.title }];
				recent = [{ title: b.title, ok: !!patch.cover_url }, ...recent].slice(0, 5);
			}
		} catch (e) {
			error = `Stopped: ${(e as Error).message}. Your progress is saved; tap Start to continue.`;
		} finally {
			running = false;
			await wakeLock?.release().catch(() => {});
			wakeLock = null;
		}
	}

	onDestroy(() => {
		stopRequested = true;
	});

	const minutes = (n: number) => Math.max(1, Math.round((n * PACE_MS * 1.5) / 60000));
</script>

<a class="back" href="/settings">← Settings</a>
<h1 class="page-title">Match books</h1>

<p class="muted intro">
	Finds covers and page counts on Open Library for books that don't have a cover, using the ISBN
	when there is one. Only clear matches (same title and author) are saved; nothing you've set is
	overwritten.
</p>

{#if isbnsAdded > 0}<Alert variant="success">Added ISBNs to {isbnsAdded} books.</Alert>{/if}
{#if error}<Alert variant="warning">{error}</Alert>{/if}

{#if !books && !error}
	<Spinner label="Loading books" />
{:else if books}
	<section class="panel">
		{#if running || done > 0}
			<div class="progress-row">
				<Progress value={done} max={Math.max(total, 1)} ariaLabel="Matching progress" />
				<strong>{done} / {total}</strong>
			</div>
			<dl class="counts">
				<div>
					<dt>Covers found</dt>
					<dd>{matched}</dd>
				</div>
				<div>
					<dt>Matched, no cover</dt>
					<dd>{noCover}</dd>
				</div>
				<div>
					<dt>No clear match</dt>
					<dd>{skipped.length}</dd>
				</div>
			</dl>
			{#if recent.length}
				<ul class="recent">
					{#each recent as r, i (i + r.title)}
						<li class:ok={r.ok}>{r.ok ? '✓' : '–'} {r.title}</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if !running}
			{#if queue.length}
				<p>
					<strong>{queue.length}</strong>
					{queue.length === 1 ? 'book' : 'books'} to check · about {minutes(queue.length)} min. Keep the
					app open; you can stop any time and pick up later.
				</p>
				<Button
					variant="primary"
					size="lg"
					fullWidth
					label={done ? 'Continue' : 'Start'}
					onclick={run}
				/>
			{:else}
				<p class="muted">
					{done ? 'Done.' : 'Every book already has a cover or has been checked.'}
				</p>
			{/if}
			{#if alreadyTried > 0}
				<Checkbox
					id="retry"
					label={`Also retry ${alreadyTried} ${alreadyTried === 1 ? 'book' : 'books'} checked before without a clear match`}
					bind:checked={retrySkipped}
				/>
			{/if}
		{:else}
			<Button
				variant="secondary"
				size="lg"
				fullWidth
				label="Stop"
				onclick={() => (stopRequested = true)}
			/>
		{/if}
	</section>

	{#if skipped.length}
		<section>
			<h2>No clear match</h2>
			<p class="muted">Open a book and use Find cover to pick one yourself.</p>
			<ul class="skipped">
				{#each skipped as s (s.id)}
					<li><a href={`/book/${s.id}`}>{s.title}</a></li>
				{/each}
			</ul>
		</section>
	{/if}
{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	.intro {
		margin: 0 0 1rem;
	}
	.panel {
		display: grid;
		gap: 1rem;
		padding: 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
		margin-bottom: 1.5rem;
	}
	.panel p {
		margin: 0;
	}
	.progress-row {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.75rem;
		align-items: center;
		font-variant-numeric: tabular-nums;
	}
	.counts {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
		margin: 0;
	}
	.counts dt {
		font-size: var(--cinder-text-xs);
		color: var(--cinder-text-muted);
	}
	.counts dd {
		margin: 0;
		font-weight: 700;
		font-size: 1.2rem;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.recent {
		display: grid;
		gap: 0.25rem;
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
	}
	.recent li {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.recent li.ok {
		color: var(--cinder-status-success-text);
	}
	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}
	.skipped {
		display: grid;
		gap: 0.25rem;
		margin-top: 0.5rem;
		max-height: 20rem;
		overflow: auto;
	}
	.skipped a {
		color: inherit;
	}
</style>
