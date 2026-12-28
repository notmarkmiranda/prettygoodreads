<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Badge from '@lostgradient/cinder/badge';
	import Progress from '@lostgradient/cinder/progress';
	import NumberInput from '@lostgradient/cinder/number-input';
	import DateField from '#lib/components/DateField.svelte';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import ConfirmDialog from '@lostgradient/cinder/confirm-dialog';
	import { afterNavigate, goto } from '$app/navigation';
	import { viewing } from '#lib/viewAs.svelte.ts';
	import { offerUndo, undo } from '#lib/undo.svelte.ts';
	import { page } from '$app/state';
	import BookForm, { type BookFormValue } from '#lib/components/BookForm.svelte';
	import CoverPicker from '#lib/components/CoverPicker.svelte';
	import BookMeta from '#lib/components/BookMeta.svelte';
	import TagSuggestions from '#lib/components/TagSuggestions.svelte';
	import RatingPicker from '#lib/components/RatingPicker.svelte';
	import RatingSummary from '#lib/components/RatingSummary.svelte';
	import { ratingKey, type Rating, type RatingCounts } from '#lib/ratings.ts';
	import ReadsList from '#lib/components/ReadsList.svelte';
	import RecommendPanel from '#lib/components/RecommendPanel.svelte';
	import UpNextForm, { type UpNextFormValue } from '#lib/components/UpNextForm.svelte';
	import { holdLabel } from '#lib/holds.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { upNextFromBook, upNextToBook } from '#lib/upNext.ts';
	import { extrasToRow } from '#lib/tags.ts';
	import { coverPatch, type BookResult } from '#lib/openlibrary.ts';
	import {
		addLog,
		createReread,
		getBook,
		listReads,
		listLogs,
		listProgress,
		updateBook,
		updateLog,
		deleteLog,
		deleteBook,
		unstartBook,
		type Book,
		type Log,
		type ProgressRow,
		NotFoundError,
		shareCodeForBook,
		setRating,
		ratingCounts
	} from '#lib/data.ts';
	import { summarize, localToday, daysBetween } from '#lib/progress.ts';
	import { formatDate, pct, plural } from '#lib/format.ts';
	import { appSettings, loadAppSettings } from '#lib/appSettings.svelte.ts';
	import { discussAvailable } from '#lib/discussFlow.svelte.ts';

	const id = page.params.id as string;

	let book = $state<Book | null>(null);
	// Every read of this book (first read and rereads), oldest first.
	let reads = $state<Book[]>([]);
	let logs = $state<Log[]>([]);
	let days = $state<ProgressRow[]>([]);
	let error = $state('');
	let editingBook = $state<BookFormValue | null>(null);
	let editingLog = $state<{ id: string; date: string | undefined; percent: number | null } | null>(
		null
	);
	let busy = $state(false);
	let confirmDeleteLog = $state<Log | null>(null);
	let confirmDeleteBook = $state(false);
	let confirmUnstart = $state(false);
	let notFound = $state('');
	let editingUpNext = $state<UpNextFormValue | null>(null);

	async function load() {
		try {
			[book, logs, days] = await Promise.all([getBook(id), listLogs(id), listProgress([id])]);
			reads = await listReads(book);
			loadReaders();
		} catch (e) {
			if (e instanceof NotFoundError) {
				// Someone else's book link: open it as a recommendation to add.
				const code = viewing() ? null : await shareCodeForBook(id).catch(() => null);
				if (code) return goto(`/r/${code}`, { replaceState: true });
				notFound = e.message;
			} else error = (e as Error).message;
		}
	}
	load();

	// Discuss: on every book while AI is on (never during View as).
	loadAppSettings();
	const canDiscuss = $derived(appSettings.loaded && discussAvailable());

	// Everyone's ratings of this book (yours included); shown when there are any.
	let readers = $state<RatingCounts | null>(null);
	function loadReaders() {
		if (!book) return;
		ratingCounts([ratingKey(book)])
			.then(([c]) => (readers = c))
			.catch(() => (readers = null));
	}
	let rating = $state(false);
	async function rate(r: Rating | null) {
		if (!book) return;
		const before = book.rating;
		book.rating = r;
		rating = true;
		error = '';
		try {
			await setRating(book.id, r);
			loadReaders();
		} catch (e) {
			book.rating = before;
			error = (e as Error).message;
		} finally {
			rating = false;
		}
	}

	const s = $derived(book ? summarize(book, days, localToday()) : null);
	const pagesByDay = $derived(new Map(days.map((d) => [d.logged_on, d.pages_read])));
	const daysTaken = $derived(
		book ? daysBetween(book.started_on, book.finished_on ?? localToday()) + 1 : 0
	);

	async function run(fn: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await fn();
			await load();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}

	function startEditBook() {
		if (!book) return;
		editingBook = {
			title: book.title,
			author: book.author ?? '',
			cover_url: book.cover_url,
			external_id: book.external_id,
			total_pages: book.total_pages,
			start_percent: book.start_percent,
			started_on: book.started_on,
			goal_type: book.goal_type,
			goal_date: book.goal_date,
			goal_pace: book.goal_pace,
			due_date: book.due_date,
			track_by: book.track_by,
			tags: book.tags,
			referred_by: book.referred_by ?? ''
		};
	}

	const saveBook = (v: BookFormValue) =>
		run(async () => {
			await updateBook(id, { ...v, author: v.author.trim() || null, ...extrasToRow(v) });
			editingBook = null;
		});

	const saveLog = () =>
		run(async () => {
			const e = editingLog!;
			if (e.percent === null || e.percent < 0 || e.percent > 100 || !e.date)
				throw new Error('Enter a percent from 0 to 100 and a date.');
			await updateLog(e.id, e.date, e.percent);
			editingLog = null;
		});

	// A new read of the same book: its own row, logs and finish, so it counts again.
	// Start reading sets its goal; backing out leaves it on Up next.
	async function readAgain() {
		if (!book) return;
		busy = true;
		error = '';
		try {
			const next = await createReread(book);
			await goto(`/book/${next.id}/start`);
		} catch (e) {
			error = (e as Error).message;
			busy = false;
		}
	}

	const setStatus = (status: 'reading' | 'abandoned') => run(() => updateBook(id, { status }));

	// Finishing is a 100% log for today: the database marks the book finished
	// (and dated) from it, and stats count it. Undo removes the log, which reopens it.
	const markFinished = () =>
		run(async () => {
			const logId = await addLog(id, localToday(), 100);
			offerUndo(`Finished · ${book!.title}`, () => deleteLog(logId));
		});

	// Reload after an undo.
	let seenUndo = undo.version;
	$effect(() => {
		if (undo.version !== seenUndo) {
			seenUndo = undo.version;
			load();
		}
	});

	// Back to the top of Up next; logs go with an undo that restores them.
	async function unstart() {
		if (!book) return;
		busy = true;
		error = '';
		try {
			const n = logs.length;
			const restore = await unstartBook(book, logs);
			offerUndo(
				`Moved to Up next${n ? `, removed ${n} ${n === 1 ? 'log' : 'logs'}` : ''} · ${book.title}`,
				restore
			);
			await goto('/up-next');
		} catch (e) {
			error = (e as Error).message;
			busy = false;
		}
	}

	const saveUpNext = (v: UpNextFormValue) =>
		run(async () => {
			await updateBook(id, upNextToBook(v, book!));
			editingUpNext = null;
		});

	const markReady = () => run(() => updateBook(id, { hold_status: 'ready', hold_position: null }));

	let findingCover = $state(false);
	let recommending = $state(false);
	// The result picked in Find cover, for tag suggestions from its subjects.
	let pickedSource = $state<BookResult | null>(null);

	// Attach the picked cover and fill in details the book is missing.
	// Existing values are never overwritten: total_pages drives pages-read stats,
	// so swapping in another edition's count would change past numbers.
	const pickCover = (r: BookResult) =>
		run(async () => {
			await updateBook(id, coverPatch(book!, r));
			pickedSource = r;
			findingCover = false;
		});

	// Back returns to where you came from (Library, Up next, Match books…), else home.
	let backHref = $state('/');
	afterNavigate(({ from }) => {
		if (from?.url && !from.url.pathname.startsWith(`/book/${id}`))
			backHref = from.url.pathname + from.url.search;
	});
</script>

<a class="back" href={backHref}>← Back</a>

{#if notFound}
	<Alert variant="info" heading="Book not found">{notFound}</Alert>
{:else if !book && !error}
	<Spinner label="Loading" />
{:else if book && s}
	{#if book.status === 'up_next'}
		{#if editingUpNext}
			<h1 class="page-title">Edit Up next book</h1>
			<UpNextForm
				bind:value={editingUpNext}
				submitLabel="Save changes"
				{busy}
				onsubmit={saveUpNext}
			/>
			<Button variant="ghost" fullWidth label="Cancel" onclick={() => (editingUpNext = null)} />
		{:else}
			<header class="head">
				{#if book.cover_url}<img class="cover big" src={book.cover_url} alt="" />{/if}
				<div>
					<h1 class="page-title">{book.title}</h1>
					{#if book.author}<p class="muted">{book.author}</p>{/if}
					<Badge
						variant={settings.library_holds && book.hold_status === 'ready' ? 'success' : 'neutral'}
					>
						Up next{book.up_next_rank ? ` · #${book.up_next_rank}` : ''}
					</Badge>
					<p class="readers"><RatingSummary counts={readers} label /></p>
				</div>
			</header>
			<BookMeta {book} />
			<TagSuggestions {book} source={pickedSource} onadded={load} />
			<ReadsList {book} {reads} />

			{#if !book.cover_url || !book.author}
				{#if findingCover}
					<CoverPicker
						title={book.title}
						author={book.author}
						onpick={pickCover}
						oncancel={() => (findingCover = false)}
					/>
				{:else}
					<div class="find-cover write-only">
						<Button
							variant="soft"
							size="sm"
							label={book.cover_url ? 'Fill in details' : 'Find cover'}
							onclick={() => (findingCover = true)}
						/>
					</div>
				{/if}
			{/if}

			<p class="hold-line">{holdLabel(book, localToday(), settings.library_holds)}</p>
			<dl class="facts">
				{#if settings.library_holds && book.hold_expected_on && book.hold_status === 'waiting'}<div>
						<dt>Expected</dt>
						<dd>{formatDate(book.hold_expected_on)}</dd>
					</div>{/if}
				{#if settings.library_holds && book.hold_placed_on}<div>
						<dt>Hold placed</dt>
						<dd>{formatDate(book.hold_placed_on)}</dd>
					</div>{/if}
				{#if book.total_pages}<div>
						<dt>Pages</dt>
						<dd>{book.total_pages}</dd>
					</div>{/if}
				<div>
					<dt>Added</dt>
					<dd>{formatDate(book.created_at.slice(0, 10))}</dd>
				</div>
			</dl>

			<div class="actions write-only">
				<Button href={`/book/${id}/start`} variant="primary" fullWidth label="Start reading" />
				{#if settings.library_holds && book.hold_status === 'waiting'}
					<Button
						variant="secondary"
						fullWidth
						label="Hold is ready"
						loading={busy}
						onclick={markReady}
					/>
				{/if}
				<Button
					variant="secondary"
					fullWidth
					label="Edit"
					onclick={() => (editingUpNext = upNextFromBook(book!))}
				/>
				<Button
					variant="secondary"
					fullWidth
					label="Recommend"
					onclick={() => (recommending = true)}
				/>
				{#if canDiscuss}
					<Button href={`/book/${id}/discuss`} variant="secondary" fullWidth label="Discuss" />
				{/if}
			</div>
			<RecommendPanel {book} bind:open={recommending} />

			<div class="danger-zone write-only">
				<Button
					variant="soft-danger"
					label="Remove from Up next"
					onclick={() => (confirmDeleteBook = true)}
				/>
			</div>
		{/if}
	{:else if editingBook}
		<h1 class="page-title">Edit book</h1>
		<BookForm bind:value={editingBook} submitLabel="Save changes" {busy} onsubmit={saveBook} />
		<Button variant="ghost" fullWidth label="Cancel" onclick={() => (editingBook = null)} />
	{:else}
		<header class="head">
			{#if book.cover_url}<img class="cover big" src={book.cover_url} alt="" />{/if}
			<div>
				<h1 class="page-title">{book.title}</h1>
				{#if book.author}<p class="muted">{book.author}</p>{/if}
				<Badge
					variant={book.status === 'finished'
						? 'success'
						: book.status === 'abandoned'
							? 'neutral'
							: 'info'}
				>
					{book.status === 'reading'
						? 'Reading'
						: book.status === 'finished'
							? 'Finished'
							: 'Abandoned'}
				</Badge>
				<p class="readers"><RatingSummary counts={readers} label /></p>
			</div>
		</header>
		{#if book.status === 'finished' || book.status === 'abandoned'}
			<section class="rate write-only" aria-label="Your rating">
				<span class="rate-q">{book.rating ? 'Your rating' : 'How was it?'}</span>
				<RatingPicker stacked value={book.rating} onchange={rate} disabled={rating} />
			</section>
		{/if}
		<BookMeta {book} />
		<TagSuggestions {book} source={pickedSource} onadded={load} />
		<ReadsList {book} {reads} />

		{#if !book.cover_url || !book.author}
			{#if findingCover}
				<CoverPicker
					title={book.title}
					author={book.author}
					onpick={pickCover}
					oncancel={() => (findingCover = false)}
				/>
			{:else}
				<div class="find-cover write-only">
					<Button
						variant="soft"
						size="sm"
						label={book.cover_url ? 'Fill in details' : 'Find cover'}
						onclick={() => (findingCover = true)}
					/>
				</div>
			{/if}
		{/if}

		<div class="progress-row">
			<Progress value={s.current} max={100} ariaLabel="Progress" />
			<strong>{pct(s.current)}</strong>
		</div>

		<dl class="facts">
			<div>
				<dt>{s?.startsIn != null ? 'Starts' : 'Started'}</dt>
				<dd>
					{formatDate(book.started_on)}{s?.startsIn != null
						? ` (${s.startsIn === 1 ? 'tomorrow' : `in ${s.startsIn} days`})`
						: ` at ${pct(book.start_percent)}`}
				</dd>
			</div>
			{#if book.finished_on}<div>
					<dt>Finished</dt>
					<dd>{formatDate(book.finished_on)}</dd>
				</div>{/if}
			{#if s?.startsIn == null}<div>
					<dt>Days</dt>
					<dd>{plural(daysTaken, 'day')}, {plural(days.length, 'day')} logged</dd>
				</div>{/if}
			<div>
				<dt>Average</dt>
				<dd>{pct(s.averagePace, 1)}/day</dd>
			</div>
			{#if book.total_pages}<div>
					<dt>Pages</dt>
					<dd>{book.total_pages}</dd>
				</div>{/if}
			{#if book.goal_type === 'date'}<div>
					<dt>Goal</dt>
					<dd>Finish by {formatDate(book.goal_date)}</dd>
				</div>{/if}
			{#if book.goal_type === 'pace'}<div>
					<dt>Goal</dt>
					<dd>{pct(book.goal_pace, 1)}/day</dd>
				</div>{/if}
			{#if book.due_date}<div>
					<dt>Due back</dt>
					<dd>{formatDate(book.due_date)}</dd>
				</div>{/if}
		</dl>

		<!-- Main actions in a two-column grid; rarer ones as quiet links below. -->
		<div class="actions write-only">
			{#if book.status === 'reading'}
				<Button href={`/book/${id}/log`} variant="primary" fullWidth label="Log progress" />
				<Button
					variant="secondary"
					fullWidth
					label="Mark finished"
					loading={busy}
					onclick={markFinished}
				/>
			{:else if book.status === 'abandoned'}
				<Button
					variant="secondary"
					fullWidth
					label="Reopen"
					loading={busy}
					onclick={() => setStatus('reading')}
				/>
			{/if}
			{#if book.status === 'finished' || book.status === 'abandoned'}
				<Button
					variant="secondary"
					fullWidth
					label="Read again"
					loading={busy}
					onclick={readAgain}
				/>
			{/if}
			<Button variant="secondary" fullWidth label="Edit book & goal" onclick={startEditBook} />
			<Button
				variant="secondary"
				fullWidth
				label="Recommend"
				onclick={() => (recommending = true)}
			/>
			{#if canDiscuss}
				<Button href={`/book/${id}/discuss`} variant="secondary" fullWidth label="Discuss" />
			{/if}
		</div>
		{#if book.status === 'reading' || book.status === 'abandoned'}
			<div class="more-actions write-only">
				{#if book.status === 'reading'}
					<Button
						variant="ghost"
						fullWidth
						size="sm"
						label="Mark abandoned"
						loading={busy}
						onclick={() => setStatus('abandoned')}
					/>
				{/if}
				<Button
					variant="ghost"
					fullWidth
					size="sm"
					label="Back to Up next"
					loading={busy}
					onclick={() => (logs.length ? (confirmUnstart = true) : unstart())}
				/>
			</div>
		{/if}
		<RecommendPanel {book} bind:open={recommending} />

		<h2>Log history</h2>
		{#if logs.length === 0}
			<p class="muted">No logs yet.</p>
		{:else}
			<ul class="logs">
				{#each logs as log (log.id)}
					<li>
						{#if editingLog?.id === log.id}
							<div class="edit-log">
								<DateField id={`d-${log.id}`} label="Date" bind:value={editingLog.date} />
								<NumberInput
									id={`p-${log.id}`}
									label="Percent"
									commitWhileTyping
									adornment="%"
									min={0}
									value={editingLog.percent}
									onValueChange={(v) => editingLog && (editingLog.percent = v)}
								/>
								<div class="row-actions">
									<Button
										size="sm"
										variant="primary"
										label="Save"
										loading={busy}
										onclick={saveLog}
									/>
									<Button
										size="sm"
										variant="ghost"
										label="Cancel"
										onclick={() => (editingLog = null)}
									/>
								</div>
							</div>
						{:else}
							<span class="date">{formatDate(log.logged_on)}</span>
							<strong>{pct(log.percent)}</strong>
							<span class="muted">
								{#if pagesByDay.get(log.logged_on) !== undefined}{pagesByDay.get(log.logged_on)} pp{/if}
							</span>
							<span class="row-actions write-only">
								<Button
									size="sm"
									variant="ghost"
									label="Edit"
									onclick={() =>
										(editingLog = { id: log.id, date: log.logged_on, percent: log.percent })}
								/>
								<Button
									size="sm"
									variant="ghost-danger"
									label="Delete"
									onclick={() => (confirmDeleteLog = log)}
								/>
							</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<div class="danger-zone write-only">
			<Button
				variant="soft-danger"
				label="Delete book"
				onclick={() => (confirmDeleteBook = true)}
			/>
		</div>
	{/if}
{/if}

{#if error}<Alert variant="danger">{error}</Alert>{/if}

<ConfirmDialog
	open={confirmDeleteLog !== null}
	title="Delete this log?"
	description={confirmDeleteLog
		? `${pct(confirmDeleteLog.percent)} on ${formatDate(confirmDeleteLog.logged_on)}`
		: ''}
	confirmLabel="Delete"
	destructive
	onConfirm={() => {
		const log = confirmDeleteLog!;
		confirmDeleteLog = null;
		run(() => deleteLog(log.id));
	}}
	onCancel={() => (confirmDeleteLog = null)}
/>

<ConfirmDialog
	bind:open={confirmUnstart}
	title="Move back to Up next?"
	description={`This removes its ${logs.length} ${logs.length === 1 ? 'log' : 'logs'} so they don't count in your stats. You can undo right after.`}
	confirmLabel="Move to Up next"
	onConfirm={() => {
		confirmUnstart = false;
		unstart();
	}}
/>

<ConfirmDialog
	bind:open={confirmDeleteBook}
	title={book?.status === 'up_next' ? 'Remove from Up next?' : 'Delete this book?'}
	description={book?.status === 'up_next'
		? 'This removes the book from your shelf.'
		: "This removes the book and all of its logs. It can't be undone."}
	confirmLabel={book?.status === 'up_next' ? 'Remove' : 'Delete book'}
	destructive
	onConfirm={async () => {
		await deleteBook(id);
		await goto('/');
	}}
/>

<style>
	.head .readers {
		margin: 0.5rem 0 0;
	}
	.readers:empty {
		display: none;
	}
	.rate {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		margin: 0 0 1rem;
	}
	.rate-q {
		font-weight: 600;
	}
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	.head {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
		margin-bottom: 1rem;
	}
	.head p {
		margin: -0.75rem 0 0.5rem;
	}
	.cover.big {
		width: 5rem;
	}
	.hold-line {
		margin: 0 0 0.5rem;
		font-weight: 600;
	}
	.find-cover {
		margin: -0.25rem 0 1rem;
	}
	.progress-row {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.75rem;
		align-items: center;
		font-size: 1.25rem;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: 0.75rem;
		margin: 1rem 0;
	}
	.facts dt {
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
	}
	.facts dd {
		margin: 0;
		font-weight: 600;
	}
	.actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
	}
	/* With an odd number of buttons, the first (main) one takes the full row. */
	.actions > :global(:first-child:nth-last-child(odd)) {
		grid-column: 1 / -1;
	}
	/* Rarer actions below a divider, in the same two columns as the buttons. */
	.more-actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
		margin-top: 1rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--cinder-border-muted);
	}
	h2 {
		margin: 2rem 0 0.5rem;
		font-size: 1.1rem;
	}
	.logs {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.logs li {
		display: grid;
		grid-template-columns: 4.5rem 3.5rem 1fr auto;
		align-items: center;
		gap: 0.5rem;
		padding: 0.4rem 0;
		border-bottom: 1px solid var(--cinder-border-faint);
		font-variant-numeric: tabular-nums;
	}
	.edit-log {
		grid-column: 1 / -1;
		display: grid;
		gap: 0.5rem;
	}
	.row-actions {
		display: flex;
		gap: 0.25rem;
	}
	.danger-zone {
		margin-top: 2rem;
	}
</style>
