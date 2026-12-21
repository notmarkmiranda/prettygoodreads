<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Checkbox from '@lostgradient/cinder/checkbox';
	import Input from '@lostgradient/cinder/input';
	import Select from '@lostgradient/cinder/select';
	import { goto } from '$app/navigation';
	import {
		createBooks,
		deleteBooks,
		listBooks,
		setIsbns,
		setRatings,
		clearRatings,
		updateBooksMeta,
		type Book
	} from '#lib/data.ts';
	import {
		GoodreadsFormatError,
		applyShelfMap,
		bookExtras,
		isbnBackfill,
		isbnBackfillGap,
		metaBackfill,
		parseGoodreads,
		planImport,
		ratingBackfill,
		shelfSummary,
		toBookRow,
		unmappedShelves,
		type GoodreadsBook,
		type ImportStatus,
		type ShelfChoices
	} from '#lib/goodreads.ts';
	import { localToday } from '#lib/progress.ts';
	import { requestMatching } from '#lib/matchClient.ts';
	import { offerUndo } from '#lib/undo.svelte.ts';

	// Used on its own page (/import) and inside the first-run welcome. In the welcome,
	// onDone moves to its last step instead of navigating away.
	let { onDone }: { onDone?: () => void } = $props();

	const EXPORT_URL = 'https://www.goodreads.com/review/import';

	const LABELS: Record<ImportStatus, { label: string; detail: string }> = {
		finished: { label: 'Read', detail: 'Finished, dated by Date Read' },
		reading: { label: 'Currently reading', detail: 'Started on the date you added it' },
		up_next: { label: 'Want to read', detail: 'Added to the bottom of Up next' },
		abandoned: { label: 'Did not finish', detail: 'From a DNF / abandoned shelf' }
	};
	const ORDER: ImportStatus[] = ['finished', 'reading', 'up_next', 'abandoned'];
	const SHELF_OPTIONS = [
		{ value: 'up_next', label: 'Want to read (Up next)' },
		{ value: 'reading', label: 'Currently reading' },
		{ value: 'finished', label: 'Read' },
		{ value: 'abandoned', label: 'Did not finish' },
		{ value: 'skip', label: 'Skip these' }
	];

	let fileName = $state('');
	let parsed = $state<GoodreadsBook[] | null>(null);
	let existing = $state<Book[]>([]);
	let fillIsbns = $state(true);
	let fillRatings = $state(true);
	let fillMeta = $state(true);
	let include = $state<Record<ImportStatus, boolean>>({
		finished: true,
		reading: true,
		up_next: true,
		abandoned: true
	});
	// What to do with books on shelves we don't know (e.g. "started-but-paused").
	let shelfMap = $state<Record<string, ImportStatus | 'skip'>>({});
	// Your own shelves: topics become tags, rec- shelves fill "Recommended by".
	let useTags = $state(true);
	let tagOn = $state(new Set<string>());
	let showTagList = $state(false);
	let useRecs = $state(true);
	let recNames = $state<Record<string, string>>({});
	let error = $state('');
	let busy = $state(false);
	let showSkipped = $state(false);
	let showList = $state(false);
	// Individual books unticked in the list (e.g. the same book under a different title).
	let excluded = $state(new Set<string>());
	const rowKey = (b: GoodreadsBook) => `${b.goodreadsId}|${b.title}`;

	const books = $derived(parsed ? applyShelfMap(parsed, shelfMap) : null);
	const otherShelves = $derived(parsed ? unmappedShelves(parsed) : []);
	const summary = $derived(parsed ? shelfSummary(parsed) : null);
	const choices = $derived<ShelfChoices>({
		tagShelves: useTags ? tagOn : new Set(),
		recNames: new Map(useRecs ? Object.entries(recNames).filter(([, name]) => name.trim()) : [])
	});
	const hasChoices = $derived(choices.tagShelves.size > 0 || choices.recNames.size > 0);

	const basePlan = $derived(books ? planImport(books, existing, include) : null);
	// Books imported earlier that are missing an ISBN this export has.
	const backfill = $derived(books ? isbnBackfill(books, existing) : []);
	const doBackfill = $derived(fillIsbns && backfill.length > 0);
	const gap = $derived(books ? isbnBackfillGap(books, existing) : null);
	// Books imported earlier, not rated in the app yet, that this export rates.
	const rated = $derived(books ? ratingBackfill(books, existing) : []);
	const doRatings = $derived(fillRatings && rated.length > 0);
	// Books imported earlier that can gain tags or a recommender.
	const meta = $derived(books && hasChoices ? metaBackfill(books, existing, choices) : []);
	const doMeta = $derived(fillMeta && meta.length > 0);
	const doUpdates = $derived(doBackfill || doRatings || doMeta);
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
		parsed = null;
		excluded = new Set();
		if (!file) return;
		fileName = file.name;
		try {
			const [text, all] = await Promise.all([file.text(), listBooks()]);
			existing = all;
			const read = parseGoodreads(text);
			if (read.length === 0) {
				error = 'No books found in that file.';
				return;
			}
			shelfMap = Object.fromEntries(unmappedShelves(read).map((u) => [u.shelf, u.guess]));
			const sum = shelfSummary(read);
			tagOn = new Set(sum.tags.map((t) => t.shelf));
			recNames = Object.fromEntries(sum.recs.map((r) => [r.shelf, r.name]));
			useTags = true;
			useRecs = true;
			showTagList = false;
			parsed = read;
		} catch (err) {
			error =
				err instanceof GoodreadsFormatError
					? err.message
					: `Couldn't read the file: ${(err as Error).message}`;
		}
	}

	function finish(to: string) {
		if (onDone) onDone();
		else void goto(to);
	}

	async function runImport() {
		if (!plan || (plan.toImport.length === 0 && !doUpdates)) return;
		busy = true;
		error = '';
		try {
			const filled = doBackfill ? await setIsbns(backfill) : 0;
			const ratedCount = doRatings ? await setRatings(rated) : 0;
			const tagged = doMeta ? await updateBooksMeta(meta) : 0;
			if (plan.toImport.length) {
				const today = localToday();
				const ids = await createBooks(
					plan.toImport.map((b) =>
						toBookRow(b, today, hasChoices ? bookExtras(b, choices) : undefined)
					)
				);
				const extra =
					(filled ? `, added ISBNs to ${filled}` : '') +
					(ratedCount ? `, added ratings to ${ratedCount}` : '') +
					(tagged ? `, added tags or names to ${tagged}` : '');
				// Covers are found in the background; a failure here only delays that.
				await requestMatching().catch(() => {});
				offerUndo(
					`Imported ${ids.length} ${ids.length === 1 ? 'book' : 'books'} from Goodreads${extra}. Finding covers in the background.`,
					() => deleteBooks(ids)
				);
				finish('/');
			} else {
				await requestMatching().catch(() => {});
				if (filled && !onDone) await goto(`/match?isbns=${filled}`);
				else {
					if (ratedCount)
						offerUndo(
							`Added ratings to ${ratedCount} ${ratedCount === 1 ? 'book' : 'books'}.`,
							() => clearRatings(rated.map((r) => r.id))
						);
					finish('/library');
				}
			}
		} catch (err) {
			error = `Import failed: ${(err as Error).message}`;
			busy = false;
		}
	}
</script>

<ol class="steps">
	<li>
		Open Goodreads' <strong>Import and export</strong> page and sign in if it asks.
		<a class="open" href={EXPORT_URL} target="_blank" rel="noopener noreferrer">
			Open Goodreads export page ↗
		</a>
	</li>
	<li>
		Tap <strong>Export Library</strong>. It takes a minute or two: when
		<em>"Your export from…"</em> appears under the button, download that file.
	</li>
	<li>Come back here and choose the file you downloaded (it's a .csv).</li>
</ol>
<p class="muted tip">
	On a phone the file goes to your Files app, in Downloads. If Goodreads doesn't show Export Library
	on your phone, use your browser's "Request desktop website".
</p>

<label class="file">
	<input type="file" accept=".csv,text/csv" onchange={onFile} />
	<span class="file-button">{fileName ? 'Choose a different file' : 'Choose Goodreads CSV'}</span>
	{#if fileName}<span class="muted">{fileName}</span>{/if}
</label>

{#if error}<Alert variant="danger">{error}</Alert>{/if}

{#if plan && available && summary}
	<section class="preview">
		<h2>Found {parsed?.length} books</h2>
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

		{#if otherShelves.length}
			<div class="block">
				<h3>Other shelves in your file</h3>
				<p class="muted small">
					These aren't Goodreads' standard shelves. Choose where each one's books should go.
				</p>
				{#each otherShelves as o (o.shelf)}
					<Select
						id={`map-${o.shelf}`}
						label={`${o.shelf} (${o.count})`}
						bind:value={shelfMap[o.shelf]}
						options={SHELF_OPTIONS}
					/>
				{/each}
			</div>
		{/if}

		{#if summary.recs.length}
			<div class="block">
				<Checkbox
					id="use-recs"
					label={`Fill “Recommended by” from ${summary.recs.length} ${summary.recs.length === 1 ? 'shelf' : 'shelves'}`}
					description="Shelves like rec-nate become the name below. Clear a name to leave that shelf out."
					bind:checked={useRecs}
				/>
				{#if useRecs}
					{#each summary.recs as r (r.shelf)}
						<Input
							id={`rec-${r.shelf}`}
							label={`${r.shelf} (${r.count})`}
							maxlength={60}
							bind:value={recNames[r.shelf]}
						/>
					{/each}
				{/if}
			</div>
		{/if}

		{#if summary.tags.length}
			<div class="block">
				<Checkbox
					id="use-tags"
					label={`Turn ${tagOn.size} of your ${summary.tags.length} ${summary.tags.length === 1 ? 'shelf' : 'shelves'} into tags`}
					description="A shelf like ux-books becomes the tag “ux books” on each book on it."
					bind:checked={useTags}
				/>
				{#if useTags}
					<p class="muted small">
						<button type="button" class="link" onclick={() => (showTagList = !showTagList)}>
							{showTagList ? 'Hide' : 'Choose'} which shelves
						</button>
					</p>
					{#if showTagList}
						<ul class="review">
							{#each summary.tags as t (t.shelf)}
								<li>
									<Checkbox
										id={`tag-${t.shelf}`}
										label={`${t.tag} (${t.count})`}
										checked={tagOn.has(t.shelf)}
										onValueChange={(v: boolean) => {
											const next = new Set(tagOn);
											if (v) next.add(t.shelf);
											else next.delete(t.shelf);
											tagOn = next;
										}}
									/>
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>
		{/if}

		{#if plan.duplicates.length || plan.unmapped.length}
			<p class="muted">
				Skipping {plan.duplicates.length ? `${plan.duplicates.length} already in the app` : ''}{plan
					.duplicates.length && plan.unmapped.length
					? ' and '
					: ''}{plan.unmapped.length ? `${plan.unmapped.length} on shelves you skipped` : ''}.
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

		{#if meta.length}
			<Checkbox
				id="fill-meta"
				label={`Add tags and names to ${meta.length} ${meta.length === 1 ? 'book' : 'books'} you already imported`}
				description="Tags are only added, and a “Recommended by” only fills an empty one."
				bind:checked={fillMeta}
			/>
		{/if}

		{#if plan.toImport.length === 0 && !backfill.length && !meta.length && gap && gap.missingInFile > 0}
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
				: doUpdates
					? 'Update the books you already imported'
					: 'Nothing new to import'}
			onclick={runImport}
		/>
	</section>
{/if}

<style>
	.steps {
		margin: 0 0 0.75rem;
		padding-left: 1.25rem;
		display: grid;
		gap: 0.75rem;
	}
	.open {
		display: inline-flex;
		align-items: center;
		min-height: 2.5rem;
		margin-top: 0.5rem;
		padding: 0 1rem;
		border-radius: 999px;
		background: var(--cinder-accent-solid);
		color: var(--cinder-accent-contrast);
		font-weight: 600;
		text-decoration: none;
	}
	.tip {
		margin: 0 0 1rem;
		font-size: var(--cinder-text-sm);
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
	h3 {
		margin: 0;
		font-size: 1rem;
	}
	.block {
		display: grid;
		gap: 0.75rem;
		padding: 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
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
	.small,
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
