<script lang="ts">
	import SearchField from '@lostgradient/cinder/search-field';
	import Button from '@lostgradient/cinder/button';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import type { BookResult } from '#lib/openlibrary.ts';
	import { findBooks } from '#lib/bookSearch.ts';

	interface Props {
		title: string;
		author: string | null;
		onpick: (result: BookResult) => void;
		oncancel: () => void;
	}

	let { title, author, onpick, oncancel }: Props = $props();
	// A book that already has a cover only needs a match for its details.

	// Start from the book's title and author; the search box can refine it.
	// svelte-ignore state_referenced_locally
	const initialQuery = [title, author].filter(Boolean).join(' ');
	let query = $state(initialQuery);
	let results = $state<BookResult[] | null>(null);
	let error = $state('');

	let timer: ReturnType<typeof setTimeout> | undefined;
	let inflight: AbortController | undefined;

	async function run(q: string) {
		inflight?.abort();
		inflight = new AbortController();
		results = null;
		error = '';
		try {
			// Only results that actually have a cover are useful here.
			results = (await findBooks(q, inflight.signal)).filter((r) => r.coverUrl);
		} catch (e) {
			if ((e as Error).name !== 'AbortError') {
				error = (e as Error).message;
				results = [];
			}
		}
	}

	function onQuery(v: string) {
		query = v;
		clearTimeout(timer);
		timer = setTimeout(() => run(v), 300);
	}

	run(initialQuery);
</script>

<section class="picker" aria-label="Find a cover">
	<SearchField
		id="cover-search"
		aria-label="Search for a cover"
		value={query}
		onValueChange={onQuery}
	/>

	{#if error}
		<Alert variant="warning">{error}</Alert>
	{:else if results === null}
		<div class="status"><Spinner size="sm" label="Searching covers" /></div>
	{:else if results.length === 0}
		<p class="muted status">No covers found. Try a different search.</p>
	{:else}
		<ul class="grid">
			{#each results as r (r.externalId)}
				<li>
					<button type="button" onclick={() => onpick(r)} aria-label={`Use cover from ${r.title}`}>
						<img src={r.coverUrl} alt="" loading="lazy" />
						<span class="caption">{r.title}</span>
						<span class="caption">
							{[r.author, r.pages && `${r.pages} pp`].filter(Boolean).join(' · ')}
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<Button variant="ghost" label="Cancel" onclick={oncancel} />
</section>

<style>
	.picker {
		display: grid;
		gap: 0.75rem;
		margin: 1rem 0;
		padding: 1rem;
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
		border: 1px solid var(--cinder-border-muted);
	}
	.status {
		margin: 0;
		padding: 0.5rem 0;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grid button {
		display: grid;
		gap: 0.25rem;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.grid img {
		width: 100%;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: 0.375rem;
		background: var(--cinder-surface-inset);
	}
	.grid button:focus-visible img,
	.grid button:hover img {
		outline: 3px solid var(--cinder-accent-solid);
		outline-offset: 2px;
	}
	.caption {
		font-size: var(--cinder-text-xs);
		color: var(--cinder-text-muted);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
</style>
