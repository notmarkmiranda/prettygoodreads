<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import BookExtras from '#lib/components/BookExtras.svelte';
	import RatingSummary from '#lib/components/RatingSummary.svelte';
	import { ratingKey, type RatingCounts } from '#lib/ratings.ts';
	import {
		createBook,
		getRecommendation,
		listBooks,
		ratingCounts,
		placeUpNext,
		recordRecommendationAdd,
		type Book,
		type BookInput,
		type Recommendation
	} from '#lib/data.ts';
	import { authorsMatch, titlesMatch } from '#lib/matching.ts';
	import { extrasToRow } from '#lib/tags.ts';
	import { localToday } from '#lib/progress.ts';

	// A book someone recommended. The details are their snapshot; what you add
	// is your own copy, with your own tags and "Recommended by" them.
	const code = page.params.code as string;

	let rec = $state<Recommendation | null>(null);
	let mine = $state<Book[]>([]);
	let loaded = $state(false);
	let error = $state('');
	let busy = $state(false);
	let tags = $state<string[]>([]);
	let referredBy = $state('');
	let position = $state<'top' | 'bottom'>('bottom');
	let readers = $state<RatingCounts | null>(null);

	Promise.all([getRecommendation(code), listBooks()])
		.then(([r, books]) => {
			rec = r;
			mine = books;
			if (r) {
				tags = [...r.tags]; // a starting point you can change; theirs stays as is
				referredBy = r.from_name;
				ratingCounts([ratingKey(r)])
					.then(([c]) => (readers = c))
					.catch(() => {});
			}
		})
		.catch((e) => (error = (e as Error).message))
		.finally(() => (loaded = true));

	// Already in your library? Same ISBN, or same title and author.
	const existing = $derived(
		rec
			? (mine.find((b) => rec!.added_book_id && b.id === rec!.added_book_id) ??
					mine.find(
						(b) =>
							(rec!.isbn && b.isbn === rec!.isbn) ||
							(titlesMatch(b.title, rec!.title) &&
								(!rec!.author || !b.author || authorsMatch(b.author, [rec!.author])))
					) ??
					null)
			: null
	);

	async function add(startNow: boolean) {
		if (!rec) return;
		busy = true;
		error = '';
		try {
			const created = await createBook({
				title: rec.title,
				author: rec.author,
				cover_url: rec.cover_url,
				external_id: null,
				total_pages: rec.total_pages,
				isbn: rec.isbn,
				open_library_id: rec.open_library_id,
				...extrasToRow({ tags, referred_by: referredBy }),
				status: 'up_next',
				start_percent: 0,
				started_on: localToday(),
				goal_type: null,
				goal_date: null,
				goal_pace: null,
				due_date: null
			} as BookInput);
			if (!startNow && position === 'top') await placeUpNext(created.id, 1);
			// Let the sender see it was added; never block adding on this.
			await recordRecommendationAdd(code, created.id).catch(() => {});
			await goto(startNow ? `/book/${created.id}/start` : `/book/${created.id}`, {
				replace: true
			});
		} catch (e) {
			error = (e as Error).message;
			busy = false;
		}
	}
</script>

{#if !loaded}
	<div class="loading"><Spinner label="Loading recommendation" /></div>
{:else if error && !rec}
	<Alert variant="danger" heading="Couldn't open this recommendation">{error}</Alert>
{:else if !rec}
	<h1 class="page-title">Recommendation not found</h1>
	<p class="muted">This link doesn't work. It may have been mistyped or deleted.</p>
	<Button href="/" variant="secondary" label="Go to your books" />
{:else}
	<p class="from">
		<strong>{rec.is_mine ? 'You' : rec.from_name}</strong> recommended
	</p>
	<header class="head">
		{#if rec.cover_url}
			<img class="cover big" src={rec.cover_url} alt="" />
		{:else}
			<span class="cover big" aria-hidden="true"></span>
		{/if}
		<div class="info">
			<h1 class="page-title">{rec.title}</h1>
			{#if rec.author}<p class="muted">{rec.author}</p>{/if}
			{#if rec.total_pages}<p class="muted small">{rec.total_pages} pages</p>{/if}
			<RatingSummary counts={readers} label />
		</div>
	</header>

	{#if rec.note}
		<blockquote class="note">
			“{rec.note}”
			<cite>— {rec.from_name}</cite>
		</blockquote>
	{/if}

	{#if rec.is_mine}
		<Alert variant="info">
			This is your recommendation. Send this page's link to anyone with a Good Pages account.
		</Alert>
	{:else if rec.added_book_id}
		<Alert variant="success">
			You added this. <a href={`/book/${rec.added_book_id}`}>Open your copy</a>
		</Alert>
	{:else}
		{#if existing}
			<Alert variant="info">
				You already have <a href={`/book/${existing.id}`}>{existing.title}</a> in your library. You can
				still add another copy below.
			</Alert>
		{/if}

		<section class="add">
			<h2>Add to your library</h2>
			<p class="muted small">
				Tags start as {rec.from_name}'s; change them to match how you tag. This only changes your
				copy.
			</p>
			<BookExtras idPrefix="rec" bind:tags bind:referred_by={referredBy} />
			<SegmentedControl
				id="rec-position"
				label="Where in Up next"
				selectionMode="single"
				bind:value={position}
				fullWidth
			>
				<Segment value="top">Top</Segment>
				<Segment value="bottom">Bottom</Segment>
			</SegmentedControl>
			{#if error}<Alert variant="danger">{error}</Alert>{/if}
			<div class="actions">
				<Button
					variant="primary"
					size="lg"
					label="Add to Up next"
					loading={busy}
					onclick={() => add(false)}
				/>
				<Button variant="secondary" size="lg" label="Start reading" onclick={() => add(true)} />
			</div>
		</section>
	{/if}
{/if}

<style>
	.loading {
		display: grid;
		place-items: center;
		padding: 3rem;
	}
	.from {
		margin: 0.5rem 0;
		color: var(--cinder-text-muted);
	}
	.head {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
		margin-bottom: 1rem;
	}
	.cover.big {
		width: 6rem;
	}
	.info {
		display: grid;
		gap: 0.25rem;
		min-width: 0;
	}
	.info p {
		margin: 0;
	}
	.small {
		font-size: var(--cinder-text-sm);
	}
	.note {
		margin: 0 0 1rem;
		padding: 0.75rem 1rem;
		border-left: 3px solid var(--cinder-accent-solid);
		background: var(--cinder-surface-raised);
		border-radius: 0 0.5rem 0.5rem 0;
	}
	.note cite {
		display: block;
		margin-top: 0.25rem;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-sm);
		font-style: normal;
	}
	.add {
		display: grid;
		gap: 1rem;
		margin-top: 1rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	.add p {
		margin: -0.5rem 0 0;
	}
	.actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
	}
</style>
