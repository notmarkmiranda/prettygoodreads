<script lang="ts">
	import SearchField from '@lostgradient/cinder/search-field';
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { listBooks, type Book } from '#lib/data.ts';
	import {
		FILTERS,
		filterCounts,
		libraryList,
		parseFilter,
		statusLine,
		type LibraryFilter
	} from '#lib/library.ts';
	import { tagCounts } from '#lib/tags.ts';

	// Every book you've added, by status. The filter lives in the URL so Back
	// from a book returns to the same list.
	const PAGE = 100;

	let books = $state<Book[] | null>(null);
	let error = $state('');
	let filter = $state<LibraryFilter>(parseFilter(page.url.searchParams.get('status')));
	let tag = $state<string | null>(page.url.searchParams.get('tag'));
	let query = $state('');
	let limit = $state(PAGE);
	let allTags = $state(false);

	listBooks()
		.then((b) => (books = b))
		.catch((e) => (error = (e as Error).message));

	// Status and tag live in the URL, so Back from a book returns to the same list.
	function syncUrl() {
		const url = new URL(page.url.href);
		if (filter === 'all') url.searchParams.delete('status');
		else url.searchParams.set('status', filter);
		if (tag) url.searchParams.set('tag', tag);
		else url.searchParams.delete('tag');
		goto(url, { replace: true, reset: false });
	}

	function choose(f: LibraryFilter) {
		filter = f;
		limit = PAGE;
		syncUrl();
	}

	function chooseTag(t: string | null) {
		tag = tag === t ? null : t;
		limit = PAGE;
		syncUrl();
	}

	// Status counts follow the chosen tag, so the chips match what's listed.
	const tagged = $derived(books && tag ? books.filter((b) => b.tags.includes(tag!)) : books);
	const counts = $derived(tagged ? filterCounts(tagged) : null);
	const tags = $derived(books ? tagCounts(books) : []);
	const TAGS_SHOWN = 12;
	const visibleTags = $derived(
		allTags || tags.length <= TAGS_SHOWN
			? tags
			: // Keep the chosen tag visible even if it's not in the top few.
				[...tags.slice(0, TAGS_SHOWN), ...tags.filter((t, i) => i >= TAGS_SHOWN && t.tag === tag)]
	);
	const shown = $derived(books ? libraryList(books, filter, query, tag) : []);
</script>

<a class="back" href="/">← Reading</a>
<h1 class="page-title">Library</h1>

{#if error}
	<Alert variant="danger" heading="Couldn't load your books">{error}</Alert>
{:else if !books || !counts}
	<div class="loading"><Spinner label="Loading books" /></div>
{:else}
	<SearchField
		id="library-search"
		aria-label="Search your books"
		placeholder="Search title, author, tag or recommender"
		value={query}
		onValueChange={(v: string) => {
			query = v;
			limit = PAGE;
		}}
	/>

	<div class="filters" role="group" aria-label="Show">
		{#each FILTERS as f (f.value)}
			<button
				type="button"
				class="chip"
				aria-pressed={filter === f.value}
				onclick={() => choose(f.value)}
			>
				{f.label} <span class="count">{counts[f.value]}</span>
			</button>
		{/each}
	</div>

	{#if tags.length}
		<div class="filters tags" role="group" aria-label="Tag">
			{#each visibleTags as t (t.tag)}
				<button
					type="button"
					class="chip tag"
					aria-pressed={tag === t.tag}
					onclick={() => chooseTag(t.tag)}
				>
					#{t.tag} <span class="count">{t.count}</span>
				</button>
			{/each}
			{#if tags.length > TAGS_SHOWN}
				<button type="button" class="chip more" onclick={() => (allTags = !allTags)}>
					{allTags ? 'Fewer tags' : `All ${tags.length} tags`}
				</button>
			{/if}
		</div>
	{/if}

	{#if shown.length === 0}
		<p class="muted empty">
			{query.trim()
				? 'No books match that search.'
				: tag
					? `No books tagged #${tag} here.`
					: 'No books here yet.'}
		</p>
	{:else}
		<ul class="list">
			{#each shown.slice(0, limit) as book (book.id)}
				<li>
					<a href={`/book/${book.id}`}>
						{#if book.cover_url}
							<img class="cover" src={book.cover_url} alt="" loading="lazy" />
						{:else}
							<span class="cover" aria-hidden="true"></span>
						{/if}
						<span class="info">
							<strong>{book.title}</strong>
							{#if book.author}<span class="muted">{book.author}</span>{/if}
							<span class="status" data-status={book.status}>{statusLine(book)}</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
		{#if shown.length > limit}
			<Button
				variant="secondary"
				fullWidth
				label={`Show more (${shown.length - limit} left)`}
				onclick={() => (limit += PAGE)}
			/>
		{/if}
	{/if}
{/if}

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
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0.75rem 0 0.5rem;
	}
	.chip {
		display: inline-flex;
		gap: 0.375rem;
		align-items: center;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--cinder-text-sm);
		cursor: pointer;
	}
	.chip[aria-pressed='true'] {
		background: var(--cinder-accent-background);
		border-color: var(--cinder-accent-border, var(--cinder-border-muted));
		font-weight: 600;
	}
	.tags {
		margin-top: 0;
	}
	.chip.tag {
		border-style: dashed;
	}
	.chip.more {
		color: var(--cinder-accent-text);
		border-color: transparent;
	}
	.count {
		color: var(--cinder-text-muted);
		font-variant-numeric: tabular-nums;
	}
	.empty {
		padding: 1.5rem 0;
	}
	.list {
		margin: 0 0 1rem;
		padding: 0;
		list-style: none;
	}
	.list li {
		border-bottom: 1px solid var(--cinder-border-faint);
	}
	.list a {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		padding: 0.5rem 0;
		color: inherit;
		text-decoration: none;
	}
	.list .cover {
		width: 2.5rem;
		flex: none;
	}
	.info {
		display: grid;
		gap: 0.125rem;
		min-width: 0;
	}
	.info strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.status {
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
	}
</style>
