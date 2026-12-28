<script lang="ts">
	import { shareOrigin } from '#lib/config.ts';
	import SearchField from '@lostgradient/cinder/search-field';
	import Button from '@lostgradient/cinder/button';
	import SearchPlaceholder from '#lib/components/SearchPlaceholder.svelte';
	import RatingSummary from '#lib/components/RatingSummary.svelte';
	import { bookShareUrl, shareRefFor } from '#lib/publicBook.ts';
	import { ratingKey, type RatingCounts } from '#lib/ratings.ts';
	import { ratingCounts } from '#lib/data.ts';
	import Alert from '@lostgradient/cinder/alert';
	import { goto } from '$app/navigation';
	import BookForm, { type BookFormValue } from '#lib/components/BookForm.svelte';
	import UpNextForm, { type UpNextFormValue } from '#lib/components/UpNextForm.svelte';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import { page } from '$app/state';
	import { blankUpNext, upNextToBook } from '#lib/upNext.ts';
	import { extrasToRow } from '#lib/tags.ts';
	import type { BookResult } from '#lib/openlibrary.ts';
	import { findBooks } from '#lib/bookSearch.ts';
	import { createBook, listBooks, placeUpNext } from '#lib/data.ts';
	import { arrangeUpNext, rankForPosition } from '#lib/holds.ts';
	import { settings, loadSettings } from '#lib/settings.svelte.ts';
	import { addDays, localToday } from '#lib/progress.ts';
	import PicksBox from '#lib/components/PicksBox.svelte';
	import {
		picksAvailable,
		requestPicks,
		showPicks,
		startAskSession
	} from '#lib/picksFlow.svelte.ts';
	import { askLabel, askText, showAskRow, isClearRequest, AUTO_ASK_DELAY_MS } from '#lib/ask.ts';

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
			goal_date: addDays(today, 19), // 20 days, counting today
			goal_pace: null,
			due_date: null,
			track_by: 'percent',
			tags: [],
			referred_by: ''
		};
	}

	let query = $state('');
	let results = $state<BookResult[]>([]);
	let searching = $state(false);
	let searchError = $state('');
	let form = $state<BookFormValue | null>(null);
	let upForm = $state<UpNextFormValue | null>(null);
	// Numbered queue length, for the Top / Bottom / # choice.
	let queueSize = $state<number | null>(null);
	// Settings decide whether ready holds count, so wait for them first.
	Promise.all([listBooks(), loadSettings()])
		.then(([all]) => {
			queueSize = arrangeUpNext(
				all.filter((b) => b.status === 'up_next'),
				settings.library_holds
			).queue.length;
		})
		.catch(() => (queueSize = null));
	// Where the new book goes: straight to reading, or onto the Up next shelf.
	// /add?to=up-next (from the home shelf) preselects Up next.
	// New books go to Up next unless you came here to start one now.
	let dest = $state<'reading' | 'up_next'>(
		page.url.searchParams.get('to') === 'reading' ? 'reading' : 'up_next'
	);

	// Keep the shared fields in step when switching between the two forms.
	// svelte-ignore state_referenced_locally
	let lastDest = dest;
	$effect(() => {
		if (dest === lastDest || !form || !upForm) return;
		const from = lastDest === 'reading' ? form : upForm;
		const to = dest === 'reading' ? form : upForm;
		to.title = from.title;
		to.author = from.author;
		to.total_pages = from.total_pages;
		to.tags = from.tags;
		to.referred_by = from.referred_by;
		lastDest = dest;
	});
	let busy = $state(false);
	let saveError = $state('');

	// Picks: the current set as suggestions, and Ask from the search field (AI on only).
	showPicks();
	// Follow-up Asks on this visit continue the same conversation with the agent.
	startAskSession();
	// The text of the last Ask; its picks show in place of the results.
	let asked = $state<string | null>(null);
	const showAsk = $derived(picksAvailable() && showAskRow(query));
	function ask() {
		clearTimeout(autoAskTimer);
		asked = askText(query);
		requestPicks('ask', { ask: asked });
	}

	// A clear request ("parenting book under 300 pages") asks by itself once the
	// reader stops typing for a moment; anything else waits for a tap on the row.
	let autoAskTimer: ReturnType<typeof setTimeout> | undefined;
	let lastAutoAsk = '';
	function scheduleAutoAsk(v: string) {
		clearTimeout(autoAskTimer);
		if (!picksAvailable() || !isClearRequest(v) || askText(v) === lastAutoAsk) return;
		autoAskTimer = setTimeout(() => {
			if (askText(query) !== askText(v) || asked) return;
			lastAutoAsk = askText(v);
			ask();
		}, AUTO_ASK_DELAY_MS);
	}

	// Debounced search (~300 ms), cancelling any request still in flight.
	let timer: ReturnType<typeof setTimeout> | undefined;
	let inflight: AbortController | undefined;
	function onQuery(v: string) {
		query = v;
		asked = null;
		scheduleAutoAsk(v);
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
				results = await findBooks(v, inflight.signal);
				searchError = '';
				loadResultRatings(results);
			} catch (e) {
				if ((e as Error).name !== 'AbortError') searchError = (e as Error).message;
			} finally {
				searching = false;
			}
		}, 300);
	}

	// Everyone's ratings for the results, by externalId; fetched after they show.
	let resultRatings = $state<Map<string, RatingCounts>>(new Map());
	function loadResultRatings(rs: BookResult[]) {
		resultRatings = new Map();
		if (!rs.length) return;
		ratingCounts(rs.map((r) => ratingKey(r)))
			.then((cs) => {
				if (results !== rs) return; // a newer search replaced these
				resultRatings = new Map(rs.map((r, i) => [r.externalId, cs[i]]));
			})
			.catch(() => {});
	}

	// Share a search result's public page (/b/<work ID>). On phones the share
	// sheet; otherwise copy the link. Both start inside the tap (no await first),
	// which browsers require.
	let shared = $state<string | null>(null);
	let shareLink = $state('');
	function shareResult(r: BookResult) {
		const ref = shareRefFor(r);
		const url = ref ? bookShareUrl(ref, shareOrigin()) : null;
		if (!url) return;
		shareLink = '';
		// Phones and tablets: the share sheet, with the link only (the preview card
		// shows the title and cover; extra text ends up pasted in front of the link).
		// Computers: just copy it.
		if (navigator.share && matchMedia('(pointer: coarse)').matches) {
			navigator.share({ url }).catch(() => {}); // closed the sheet
			return;
		}
		navigator.clipboard
			.writeText(url)
			.then(() => {
				shared = r.externalId;
				setTimeout(() => {
					if (shared === r.externalId) shared = null;
				}, 2000);
			})
			.catch(() => (shareLink = url)); // no clipboard access: show it to copy by hand
	}

	// The picked edition's ISBN, saved with the book (helps later matching).
	let pickedIsbn: string | null = null;
	// The picked result, for tag suggestions from its subjects.
	let picked = $state<BookResult | null>(null);
	// The details as currently edited, in whichever form is showing.
	const shown = $derived(dest === 'reading' ? form : upForm);

	function open(fields: Partial<BookFormValue> = {}) {
		pickedIsbn = null;
		picked = null;
		form = { ...blank(), ...fields };
		upForm = { ...blankUpNext(), ...fields };
	}

	function pick(r: BookResult) {
		open({
			title: r.title,
			author: r.author ?? '',
			cover_url: r.coverUrl,
			external_id: r.externalId,
			total_pages: r.pages
		});
		pickedIsbn = r.isbn ?? null;
		picked = r;
	}

	async function saveUpNext(v: UpNextFormValue) {
		busy = true;
		saveError = '';
		try {
			// started_on is a placeholder until Start reading sets it.
			const created = await createBook({
				...upNextToBook(v),
				isbn: pickedIsbn,
				start_percent: 0,
				started_on: today,
				goal_type: null,
				goal_date: null,
				goal_pace: null,
				due_date: null
			} as Parameters<typeof createBook>[0]);
			// New books land at the bottom; move it if Top or a number was chosen.
			const k = v.position === 'top' ? 1 : v.position === 'number' ? v.position_number : null;
			if (k) {
				const all = (await listBooks()).filter((b) => b.status === 'up_next');
				const { queue } = arrangeUpNext(all, settings.library_holds);
				const rank = rankForPosition(queue, created.id, k);
				if (rank !== null) await placeUpNext(created.id, rank);
			}
			await goto('/up-next');
		} catch (e) {
			saveError = (e as Error).message;
			busy = false;
		}
	}

	async function save(v: BookFormValue) {
		busy = true;
		saveError = '';
		try {
			await createBook({
				...v,
				author: v.author.trim() || null,
				...extrasToRow(v),
				isbn: pickedIsbn
			});
			await goto('/');
		} catch (e) {
			saveError = (e as Error).message;
			busy = false;
		}
	}
</script>

{#if form && upForm}
	<div class="back">
		<Button variant="ghost" size="sm" label="← Back to search" onclick={() => (form = null)} />
	</div>
{/if}
<h1 class="page-title">Add a book</h1>

{#if form && upForm}
	{#if picked}
		<!-- The book you picked from search; edit the details below. -->
		<div class="picked">
			{#if shown?.cover_url}<img class="cover" src={shown.cover_url} alt="" />{/if}
			<div class="picked-info">
				<strong>{shown?.title || picked.title}</strong>
				{#if shown?.author}<span class="muted">{shown.author}</span>{/if}
				{#if picked.pages}<span class="muted small">{picked.pages} pages</span>{/if}
				<RatingSummary counts={resultRatings.get(picked.externalId)} label />
			</div>
		</div>
	{/if}
	<div class="dest">
		<SegmentedControl id="dest" label="Add to" selectionMode="single" bind:value={dest} fullWidth>
			<Segment value="up_next">Up next</Segment>
			<Segment value="reading">Start reading</Segment>
		</SegmentedControl>
	</div>
	{#if dest === 'reading'}
		<BookForm
			bind:value={form}
			submitLabel="Start reading"
			starting
			{busy}
			source={picked}
			onsubmit={save}
		/>
	{:else}
		<UpNextForm
			bind:value={upForm}
			submitLabel="Add to Up next"
			{busy}
			{queueSize}
			source={picked}
			onsubmit={saveUpNext}
		/>
	{/if}
	{#if saveError}<Alert variant="danger">{saveError}</Alert>{/if}
{:else}
	<SearchField
		id="search"
		aria-label="Search books"
		placeholder="Title, author or ISBN"
		value={query}
		onValueChange={onQuery}
		size="lg"
	/>

	{#snippet askRow()}
		<button type="button" class="ask" onclick={ask}>
			<span class="ask-icon" aria-hidden="true">✦</span>
			<span class="ask-label">{askLabel(query)}</span>
		</button>
	{/snippet}

	{#if showAsk && !asked}{@render askRow()}{/if}

	{#if asked}
		<PicksBox heading={`Picks for '${asked}'`} showMessage />
		<div class="back-to-search">
			<Button variant="ghost" size="sm" label="← Back to results" onclick={() => (asked = null)} />
		</div>
	{:else if query.trim().length < 2}
		<PicksBox heading="Suggestions" />
	{/if}

	{#if asked}
		<!-- Ask results replace the search results until the text changes. -->
	{:else if searching}
		<SearchPlaceholder />
	{:else if searchError}
		<Alert variant="warning">{searchError}</Alert>
	{:else if query.trim().length >= 2 && results.length === 0}
		<p class="muted status">No matches. Try another spelling, or enter it manually.</p>
	{/if}

	{#if !searching && !asked}
		<ul class="results">
			{#each results as r (r.externalId)}
				<li class="result">
					<button type="button" class="pick" onclick={() => pick(r)}>
						{#if r.coverUrl}
							<img class="cover" src={r.coverUrl} alt="" loading="lazy" />
						{:else}
							<span class="cover" aria-hidden="true"></span>
						{/if}
						<span class="info">
							<strong>{r.title}</strong>
							<span class="muted">{r.author ?? 'Unknown author'}</span>
							<span class="muted">{r.pages ? `${r.pages} pages` : 'Page count unknown'}</span>
							<RatingSummary counts={resultRatings.get(r.externalId)} compact />
						</span>
					</button>
					{#if shareRefFor(r)}
						<button
							type="button"
							class="share"
							aria-label={`Share ${r.title}`}
							onclick={() => shareResult(r)}
						>
							{shared === r.externalId ? 'Copied' : 'Share'}
						</button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if shareLink}
			<p class="share-link">
				Copy this link: <input
					readonly
					value={shareLink}
					onfocus={(e) => e.currentTarget.select()}
				/>
			</p>
		{/if}
	{/if}

	<Button variant="secondary" size="lg" fullWidth label="Enter manually" onclick={() => open()} />
{/if}

<style>
	.ask {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		width: 100%;
		margin: 0.75rem 0;
		padding: 0.75rem;
		border: 1px dashed var(--cinder-border-muted);
		border-radius: 0.5rem;
		background: none;
		color: var(--cinder-accent-text);
		font: inherit;
		font-weight: 600;
		text-align: start;
		cursor: pointer;
	}
	.ask:hover,
	.ask:focus-visible {
		background: var(--cinder-surface-hover);
	}
	.ask-icon {
		flex: none;
		width: 2.5rem;
		text-align: center;
	}
	.ask-label {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.back-to-search {
		margin: 0.25rem 0 0.5rem -12px;
	}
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
	.result {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.results .share {
		flex: none;
		width: auto;
		padding: 0.375rem 0.875rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 999px;
		font-size: var(--cinder-text-sm);
		font-weight: 600;
	}
	.share-link {
		display: grid;
		gap: 0.25rem;
		font-size: var(--cinder-text-sm);
	}
	.share-link input {
		font: inherit;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.375rem;
		background: var(--cinder-surface-raised);
		color: inherit;
	}
	.results .pick {
		flex: 1;
		min-width: 0;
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
	.dest {
		margin-bottom: 1rem;
	}
	.back {
		margin: 0 0 0.25rem -12px; /* line the text up with the page edge */
	}
	.picked {
		display: flex;
		gap: 0.875rem;
		align-items: center;
		margin-bottom: 1.25rem;
	}
	.picked-info {
		display: grid;
		gap: 0.125rem;
		min-width: 0;
	}
	.picked-info .small {
		font-size: var(--cinder-text-sm);
	}
</style>
