<script lang="ts">
	import SearchField from '@lostgradient/cinder/search-field';
	import Button from '@lostgradient/cinder/button';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import { goto } from '$app/navigation';
	import BookForm, { type BookFormValue } from '#lib/components/BookForm.svelte';
	import { searchBooks, type BookResult } from '#lib/openlibrary.ts';
	import { createBook } from '#lib/data.ts';
	import { addDays, localToday } from '#lib/progress.ts';

	const today = localToday();

	function blank(): BookFormValue {
		return {
			title: '',
			author: '',
			cover_url: null,
			external_id: null,
			total_pages: null,
			start_percent: 0,
			started_on: today,
			goal_type: 'date',
			goal_date: addDays(today, 20),
			goal_pace: null,
			due_date: null,
			track_by: 'percent'
		};
	}

	let query = $state('');
	let results = $state<BookResult[]>([]);
	let searching = $state(false);
	let searchError = $state('');
	let form = $state<BookFormValue | null>(null);
	let busy = $state(false);
	let saveError = $state('');

	// Debounced search (~300 ms), cancelling any request still in flight.
	let timer: ReturnType<typeof setTimeout> | undefined;
	let inflight: AbortController | undefined;
	function onQuery(v: string) {
		query = v;
		clearTimeout(timer);
		inflight?.abort();
		if (v.trim().length < 2) {
			results = [];
			searching = false;
			return;
		}
		searching = true;
		timer = setTimeout(async () => {
			inflight = new AbortController();
			try {
				results = await searchBooks(v, inflight.signal);
				searchError = '';
			} catch (e) {
				if ((e as Error).name !== 'AbortError') searchError = (e as Error).message;
			} finally {
				searching = false;
			}
		}, 300);
	}

	function pick(r: BookResult) {
		form = {
			...blank(),
			title: r.title,
			author: r.author ?? '',
			cover_url: r.coverUrl,
			external_id: r.externalId,
			total_pages: r.pages
		};
	}

	async function save(v: BookFormValue) {
		busy = true;
		saveError = '';
		try {
			await createBook({ ...v, author: v.author.trim() || null });
			await goto('/');
		} catch (e) {
			saveError = (e as Error).message;
			busy = false;
		}
	}
</script>

<h1 class="page-title">Add a book</h1>

{#if form}
	<div class="picked">
		{#if form.cover_url}<img class="cover" src={form.cover_url} alt="" />{/if}
		<Button variant="ghost" size="sm" label="← Back to search" onclick={() => (form = null)} />
	</div>
	<BookForm bind:value={form} submitLabel="Add book" {busy} onsubmit={save} />
	{#if saveError}<Alert variant="danger">{saveError}</Alert>{/if}
{:else}
	<SearchField
		id="search"
		aria-label="Search books"
		placeholder="Search by title or author"
		value={query}
		onValueChange={onQuery}
		size="lg"
	/>

	{#if searching}
		<div class="status"><Spinner size="sm" label="Searching" /></div>
	{:else if searchError}
		<Alert variant="warning">{searchError}</Alert>
	{:else if query.trim().length >= 2 && results.length === 0}
		<p class="muted status">No matches. Try another spelling, or enter it manually.</p>
	{/if}

	<ul class="results">
		{#each results as r (r.externalId)}
			<li>
				<button type="button" onclick={() => pick(r)}>
					{#if r.coverUrl}
						<img class="cover" src={r.coverUrl} alt="" loading="lazy" />
					{:else}
						<span class="cover" aria-hidden="true"></span>
					{/if}
					<span class="info">
						<strong>{r.title}</strong>
						<span class="muted">{r.author ?? 'Unknown author'}</span>
						<span class="muted">{r.pages ? `${r.pages} pages` : 'Page count unknown'}</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>

	<Button
		variant="secondary"
		size="lg"
		fullWidth
		label="Enter manually"
		onclick={() => (form = blank())}
	/>
{/if}

<style>
	.status {
		padding: 1rem 0;
	}
	.results {
		margin: 1rem 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.25rem;
	}
	.results button {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		width: 100%;
		padding: 0.5rem;
		border: 0;
		border-radius: 0.5rem;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.results button:hover,
	.results button:focus-visible {
		background: var(--cinder-surface-hover);
	}
	.info {
		display: grid;
		gap: 0.125rem;
		min-width: 0;
	}
	.picked {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		margin-bottom: 1rem;
	}
</style>
