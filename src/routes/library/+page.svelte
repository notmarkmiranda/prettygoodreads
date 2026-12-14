<script lang="ts">
	import SearchField from '@lostgradient/cinder/search-field';
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { listBooks, ratingCounts, setRating, type Book } from '#lib/data.ts';
	import {
		FILTERS,
		filterCounts,
		libraryList,
		parseFilter,
		recommenderCounts,
		recommenderKey,
		statusLine,
		SECTION_LABELS,
		matchesRating,
		parseRatingFilter,
		ratingFilterCounts,
		type LibraryFilter,
		type RatingFilter
	} from '#lib/library.ts';
	import {
		RATINGS,
		ratingKey,
		totalRatings,
		type Rating,
		type RatingCounts
	} from '#lib/ratings.ts';
	import RatingSummary from '#lib/components/RatingSummary.svelte';
	import RatingPicker from '#lib/components/RatingPicker.svelte';
	import { tagCounts } from '#lib/tags.ts';

	// Every book you've added, by status. The filter lives in the URL so Back
	// from a book returns to the same list.
	const PAGE = 100;

	let books = $state<Book[] | null>(null);
	let error = $state('');
	let filter = $state<LibraryFilter>(parseFilter(page.url.searchParams.get('status')));
	let tag = $state<string | null>(page.url.searchParams.get('tag'));
	let by = $state<string | null>(page.url.searchParams.get('by'));
	let rated = $state<RatingFilter | null>(parseRatingFilter(page.url.searchParams.get('rating')));
	let allBy = $state(false);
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
		if (by) url.searchParams.set('by', by);
		else url.searchParams.delete('by');
		if (rated) url.searchParams.set('rating', rated);
		else url.searchParams.delete('rating');
		goto(url, { replace: true, reset: false });
	}

	function choose(f: LibraryFilter) {
		filter = f;
		limit = PAGE;
		syncUrl();
	}

	function chooseBy(name: string) {
		by = by && recommenderKey(by) === recommenderKey(name) ? null : name;
		limit = PAGE;
		syncUrl();
	}

	function chooseRating(r: RatingFilter) {
		rated = rated === r ? null : r;
		limit = PAGE;
		syncUrl();
	}

	function chooseTag(t: string | null) {
		tag = tag === t ? null : t;
		limit = PAGE;
		syncUrl();
	}

	// Status counts follow the chosen tag and recommender, so the chips match what's listed.
	const tagged = $derived(
		books?.filter(
			(b) =>
				(!tag || b.tags.includes(tag)) &&
				(!by || recommenderKey(b.referred_by) === recommenderKey(by)) &&
				matchesRating(b, rated)
		) ?? null
	);
	const ratingCountsShown = $derived(books ? ratingFilterCounts(books) : null);
	const RATING_CHIPS: { value: RatingFilter; label: string }[] = [
		...RATINGS.map((r) => ({ value: r.value, label: `${r.emoji} ${r.label}` })),
		{ value: 'unrated', label: 'Not rated' }
	];
	const counts = $derived(tagged ? filterCounts(tagged) : null);
	const tags = $derived(books ? tagCounts(books) : []);
	const TAGS_SHOWN = 12;
	const visibleTags = $derived(
		allTags || tags.length <= TAGS_SHOWN
			? tags
			: // Keep the chosen tag visible even if it's not in the top few.
				[...tags.slice(0, TAGS_SHOWN), ...tags.filter((t, i) => i >= TAGS_SHOWN && t.tag === tag)]
	);
	const shown = $derived(books ? libraryList(books, filter, query, tag, by, rated) : []);

	// Everyone's ratings for the books on screen, fetched as rows come into the list.
	let readers = $state<Record<string, RatingCounts>>({});
	const asked = new Set<string>();
	$effect(() => {
		const missing = shown.slice(0, limit).filter((b) => !asked.has(b.id));
		if (!missing.length) return;
		for (const b of missing) asked.add(b.id);
		ratingCounts(missing.map((b) => ratingKey(b)))
			.then((cs) => {
				const next = { ...readers };
				missing.forEach((b, i) => (next[b.id] = cs[i]));
				readers = next;
			})
			.catch(() => missing.forEach((b) => asked.delete(b.id)));
	});
	// Other readers' ratings: the totals without your own (that's the stack).
	const savedRating: Record<string, Rating | null> = {};
	function others(b: Book): RatingCounts | undefined {
		const c = readers[b.id];
		// Totals were fetched with your rating as it was then.
		const mine = b.id in savedRating ? savedRating[b.id] : b.rating;
		if (!c || !mine) return c;
		return { ...c, [mine]: Math.max(c[mine] - 1, 0) };
	}

	// Rate from the list; put it back if saving fails.
	async function rate(book: Book, r: Rating | null) {
		const before = book.rating;
		if (!(book.id in savedRating)) savedRating[book.id] = before;
		book.rating = r;
		try {
			await setRating(book.id, r);
		} catch (e) {
			book.rating = before;
			error = (e as Error).message;
		}
	}

	const recommenders = $derived(books ? recommenderCounts(books) : []);
	const BY_SHOWN = 8;
	const visibleBy = $derived(
		allBy || recommenders.length <= BY_SHOWN
			? recommenders
			: [
					...recommenders.slice(0, BY_SHOWN),
					...recommenders.filter(
						(r, i) => i >= BY_SHOWN && !!by && recommenderKey(r.name) === recommenderKey(by)
					)
				]
	);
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
		<p class="row-label">Tags</p>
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

	{#if ratingCountsShown && ratingCountsShown.up + ratingCountsShown.meh + ratingCountsShown.down + ratingCountsShown.unrated > 0}
		<p class="row-label">Rating</p>
		<div class="filters tags" role="group" aria-label="Rating">
			{#each RATING_CHIPS as c (c.value)}
				{#if ratingCountsShown[c.value] > 0 || rated === c.value}
					<button
						type="button"
						class="chip person"
						aria-pressed={rated === c.value}
						onclick={() => chooseRating(c.value)}
					>
						{c.label} <span class="count">{ratingCountsShown[c.value]}</span>
					</button>
				{/if}
			{/each}
		</div>
	{/if}

	{#if recommenders.length}
		<p class="row-label">Recommended by</p>
		<div class="filters tags" role="group" aria-label="Recommended by">
			{#each visibleBy as r (r.name)}
				<button
					type="button"
					class="chip person"
					aria-pressed={!!by && recommenderKey(by) === recommenderKey(r.name)}
					onclick={() => chooseBy(r.name)}
				>
					{r.name} <span class="count">{r.count}</span>
				</button>
			{/each}
			{#if recommenders.length > BY_SHOWN}
				<button type="button" class="chip more" onclick={() => (allBy = !allBy)}>
					{allBy ? 'Fewer' : `All ${recommenders.length}`}
				</button>
			{/if}
		</div>
	{/if}

	{#if shown.length === 0}
		<p class="muted empty">
			{query.trim()
				? 'No books match that search.'
				: tag || by || rated
					? 'No books match these filters.'
					: 'No books here yet.'}
		</p>
	{:else}
		<ul class="list">
			{#each shown.slice(0, limit) as book, i (book.id)}
				{#if filter === 'all' && !query.trim() && (i === 0 || shown[i - 1].status !== book.status)}
					<li class="section">
						<h2>{SECTION_LABELS[book.status]}</h2>
						<span class="muted">{shown.filter((b) => b.status === book.status).length}</span>
					</li>
				{/if}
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
							{#if totalRatings(others(book)) > 0}<span class="others">
									<span class="others-label">Others</span>
									<RatingSummary counts={others(book)} compact />
								</span>{/if}
						</span>
					</a>
					{#if book.status === 'finished' || book.status === 'abandoned'}
						<span class="rate write-only">
							<RatingPicker stacked value={book.rating} onchange={(r) => rate(book, r)} />
						</span>
					{/if}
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
	.row-label {
		margin: 0.5rem 0 0.25rem;
		font-size: var(--cinder-text-xs);
		color: var(--cinder-text-muted);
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
	.list li.section {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		padding: 1.25rem 0 0.375rem;
		border-bottom: 1px solid var(--cinder-border-muted);
	}
	.list li.section:first-child {
		padding-top: 0.25rem;
	}
	.section h2 {
		margin: 0;
		font-size: var(--cinder-text-sm);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	/* The rating stack sits beside the link, not inside it. */
	.list a {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		padding: 0.5rem 0;
		color: inherit;
		text-decoration: none;
	}
	.list li {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.list li > a {
		flex: 1;
		min-width: 0;
	}
	.rate {
		flex: none;
	}
	.others {
		display: flex;
		gap: 0.375rem;
		align-items: baseline;
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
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
