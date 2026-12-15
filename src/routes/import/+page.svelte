<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Checkbox from '@lostgradient/cinder/checkbox';
	import { goto } from '$app/navigation';
	import {
		createBooks,
		deleteBooks,
		listBooks,
		setIsbns,
		setRatings,
		clearRatings,
		type Book
	} from '#lib/data.ts';
	import {
		GoodreadsFormatError,
		parseGoodreads,
		planImport,
		isbnBackfill,
		isbnBackfillGap,
		ratingBackfill,
		toBookRow,
		type GoodreadsBook,
		type ImportStatus
	} from '#lib/goodreads.ts';
	import { localToday } from '#lib/progress.ts';
	import { requestMatching } from '#lib/matchClient.ts';
	import { offerUndo } from '#lib/undo.svelte.ts';

	const LABELS: Record<ImportStatus, { label: string; detail: string }> = {
		finished: { label: 'Read', detail: 'Finished, dated by Date Read' },
		reading: { label: 'Currently reading', detail: 'Started on the date you added it' },
		up_next: { label: 'Want to read', detail: 'Added to the bottom of Up next' },
		abandoned: { label: 'Did not finish', detail: 'From a DNF / abandoned shelf' }
	};
	const ORDER: ImportStatus[] = ['finished', 'reading', 'up_next', 'abandoned'];

	let fileName = $state('');
	let books = $state<GoodreadsBook[] | null>(null);
	let existing = $state<Book[]>([]);
	let fillIsbns = $state(true);
	let fillRatings = $state(true);
	let include = $state<Record<ImportStatus, boolean>>({
		finished: true,
		reading: true,
		up_next: true,
		abandoned: true
	});
	let error = $state('');
	let busy = $state(false);
	let showSkipped = $state(false);
	let showList = $state(false);
	// Individual books unticked in the list (e.g. the same book under a different title).
	let excluded = $state(new Set<string>());
	const rowKey = (b: GoodreadsBook) => `${b.goodreadsId}|${b.title}`;

	const basePlan = $derived(books ? planImport(books, existing, include) : null);
	// Books imported earlier that are missing an ISBN this export has.
	const backfill = $derived(books ? isbnBackfill(books, existing) : []);
	const doBackfill = $derived(fillIsbns && backfill.length > 0);
	const gap = $derived(books ? isbnBackfillGap(books, existing) : null);
	// Books imported earlier, not rated in the app yet, that this export rates.
	const rated = $derived(books ? ratingBackfill(books, existing) : []);
	const doRatings = $derived(fillRatings && rated.length > 0);
	const doUpdates = $derived(doBackfill || doRatings);
	const plan = $derived(
		basePlan && { ...basePlan, toImport: basePlan.toImport.filter((b) => !excluded.has(rowKey(b))) }
	);
	// Counts per shelf before the include toggles, so unticking shows what you'd skip.
	const available = $derived(
		books
			? planImport(books, existing, {
					finished: true,
					reading: true,
					up_next: true,
					abandoned: true
				}).counts
			: null
	);

	async function onFile(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		error = '';
		books = null;
		excluded = new Set();
		if (!file) return;
		fileName = file.name;
		try {
			const [text, all] = await Promise.all([file.text(), listBooks()]);
			existing = all;
			books = parseGoodreads(text);
			if (books.length === 0) error = 'No books found in that file.';
		} catch (err) {
			error =
				err instanceof GoodreadsFormatError
					? err.message
					: `Couldn't read the file: ${(err as Error).message}`;
		}
	}

	async function runImport() {
		if (!plan || (plan.toImport.length === 0 && !doUpdates)) return;
		busy = true;
		error = '';
		try {
			const filled = doBackfill ? await setIsbns(backfill) : 0;
			const ratedCount = doRatings ? await setRatings(rated) : 0;
			if (plan.toImport.length) {
				const today = localToday();
				const ids = await createBooks(plan.toImport.map((b) => toBookRow(b, today)));
				const extra =
					(filled ? `, added ISBNs to ${filled}` : '') +
					(ratedCount ? `, added ratings to ${ratedCount}` : '');
				// Covers are found in the background; a failure here only delays that.
				await requestMatching().catch(() => {});
				offerUndo(
					`Imported ${ids.length} ${ids.length === 1 ? 'book' : 'books'} from Goodreads${extra}. Finding covers in the background.`,
					() => deleteBooks(ids)
				);
				await goto('/');
			} else {
				await requestMatching().catch(() => {});
				if (filled) await goto(`/match?isbns=${filled}`);
				else {
					offerUndo(`Added ratings to ${ratedCount} ${ratedCount === 1 ? 'book' : 'books'}.`, () =>
						clearRatings(rated.map((r) => r.id))
					);
					await goto('/library');
				}
			}
		} catch (err) {
			error = `Import failed: ${(err as Error).message}`;
			busy = false;
		}
	}
</script>

<a class="back" href="/settings">← Settings</a>
<h1 class="page-title">Import from Goodreads</h1>

<ol class="steps muted">
	<li>On goodreads.com, open <strong>My Books</strong> → <strong>Import and export</strong>.</li>
	<li>Tap <strong>Export Library</strong>, then download the CSV when it's ready.</li>
	<li>Choose that file below.</li>
</ol>

<label class="file">
	<input type="file" accept=".csv,text/csv" onchange={onFile} />
	<span class="file-button">{fileName ? 'Choose a different file' : 'Choose Goodreads CSV'}</span>
	{#if fileName}<span class="muted">{fileName}</span>{/if}
</label>

{#if error}<Alert variant="danger">{error}</Alert>{/if}

{#if plan && available}
	<section class="preview">
		<h2>Found {books?.length} books</h2>
		<ul class="shelves">
			{#each ORDER as s (s)}
				{#if available[s] > 0}
					<li>
						<Checkbox
							id={`inc-${s}`}
							label={`${LABELS[s].label} (${available[s]})`}
							description={LABELS[s].detail}
							bind:checked={include[s]}
						/>
					</li>
				{/if}
			{/each}
		</ul>

		{#if plan.duplicates.length || plan.unmapped.length}
			<p class="muted">
				Skipping {plan.duplicates.length ? `${plan.duplicates.length} already in the app` : ''}{plan
					.duplicates.length && plan.unmapped.length
					? ' and '
					: ''}{plan.unmapped.length ? `${plan.unmapped.length} on other shelves` : ''}.
				<button type="button" class="link" onclick={() => (showSkipped = !showSkipped)}>
					{showSkipped ? 'Hide' : 'Show'}
				</button>
			</p>
			{#if showSkipped}
				<ul class="skipped muted">
					{#each plan.duplicates as b (b.goodreadsId + b.title)}
						<li>{b.title}: already in the app</li>
					{/each}
					{#each plan.unmapped as b (b.goodreadsId + b.title)}
						<li>{b.title}: shelf “{b.shelf}”</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if basePlan && basePlan.toImport.length}
			<p class="muted">
				<button type="button" class="link" onclick={() => (showList = !showList)}>
					{showList ? 'Hide' : 'Review'} the {basePlan.toImport.length} books to import
				</button>
				{#if excluded.size}· {excluded.size} unticked{/if}
			</p>
			{#if showList}
				<ul class="review">
					{#each basePlan.toImport as b (rowKey(b))}
						<li>
							<Checkbox
								id={`book-${rowKey(b)}`}
								label={b.title}
								description={`${b.author ?? 'Unknown author'} · ${LABELS[b.status!].label}`}
								checked={!excluded.has(rowKey(b))}
								onValueChange={(v: boolean) => {
									const next = new Set(excluded);
									if (v) next.delete(rowKey(b));
									else next.add(rowKey(b));
									excluded = next;
								}}
							/>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if backfill.length}
			<Checkbox
				id="fill-isbns"
				label={`Add ISBNs to ${backfill.length} ${backfill.length === 1 ? 'book' : 'books'} you already imported`}
				description="Fills in only missing ISBNs, matched by Goodreads ID. Helps Match books find covers."
				bind:checked={fillIsbns}
			/>
		{/if}

		{#if rated.length}
			<Checkbox
				id="fill-ratings"
				label={`Add ratings to ${rated.length} ${rated.length === 1 ? 'book' : 'books'} you already imported`}
				description="Goodreads stars become 😀 (4–5), 😐 (3) or ☹️ (1–2). Ratings you set in the app are kept. Everyone sees rating totals, never who gave which."
				bind:checked={fillRatings}
			/>
		{/if}

		{#if plan.toImport.length === 0 && backfill.length === 0 && gap && gap.missingInFile > 0}
			<Alert variant="info">
				Your Goodreads export has no ISBNs for {gap.missingInFile} of the books you already imported (common
				for Kindle editions), so there are none to add.
				<a href="/match">Match books</a> can still find covers by title and author.
			</Alert>
		{/if}

		<p class="muted note">
			Goodreads has no daily progress, so these books come in without logs. Finished books count
			toward books finished, not pages or days. Star ratings come in as 😀 / 😐 / ☹️; reviews aren't
			imported.
		</p>

		<Button
			variant="primary"
			size="lg"
			fullWidth
			loading={busy}
			disabled={plan.toImport.length === 0 && !doUpdates}
			label={plan.toImport.length
				? `Import ${plan.toImport.length} ${plan.toImport.length === 1 ? 'book' : 'books'}`
				: doBackfill && doRatings
					? `Add ${backfill.length} ISBNs and ${rated.length} ratings`
					: doBackfill
						? `Add ${backfill.length} ISBNs`
						: doRatings
							? `Add ${rated.length} ratings`
							: 'Nothing new to import'}
			onclick={runImport}
		/>
	</section>
{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	.steps {
		margin: 0 0 1rem;
		padding-left: 1.25rem;
		display: grid;
		gap: 0.25rem;
	}
	.file {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
		cursor: pointer;
	}
	.file input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
	}
	.file-button {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		padding: 0 1rem;
		border-radius: 999px;
		border: 1px solid var(--cinder-border-strong);
		font-weight: 600;
	}
	.file:focus-within .file-button {
		outline: 3px solid var(--cinder-accent-solid);
		outline-offset: 2px;
	}
	.preview {
		display: grid;
		gap: 1rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.shelves {
		display: grid;
		gap: 0.75rem;
	}
	.review {
		display: grid;
		gap: 0.5rem;
		max-height: 20rem;
		overflow: auto;
		padding: 0.25rem 0;
	}
	.skipped {
		display: grid;
		gap: 0.25rem;
		font-size: var(--cinder-text-sm);
		max-height: 12rem;
		overflow: auto;
	}
	p {
		margin: 0;
	}
	.note {
		font-size: var(--cinder-text-sm);
	}
	.link {
		border: 0;
		background: none;
		padding: 0;
		color: var(--cinder-accent-text);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
</style>
