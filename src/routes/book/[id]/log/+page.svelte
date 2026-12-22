<script lang="ts">
	import { selectOnTap } from '#lib/selectOnTap.ts';
	import Button from '@lostgradient/cinder/button';
	import NumberInput from '@lostgradient/cinder/number-input';
	import DateField from '#lib/components/DateField.svelte';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { getBook, listLogs, addLog, deleteLog, type Book, type Log } from '#lib/data.ts';
	import { localToday, pageToPercent, percentToPage } from '#lib/progress.ts';
	import { formatDate, pct } from '#lib/format.ts';
	import { offerUndo } from '#lib/undo.svelte.ts';
	import PicksBox from '#lib/components/PicksBox.svelte';
	import { picksAvailable, requestPicks } from '#lib/picksFlow.svelte.ts';
	import { loadAppSettings } from '#lib/appSettings.svelte.ts';

	const id = page.params.id as string;

	let book = $state<Book | null>(null);
	let logs = $state<Log[]>([]);
	// What you type: a percent, or a page number for pages-tracked books.
	let entry = $state<number | null>(null);
	let date = $state<string | undefined>(localToday());
	let busy = $state(false);
	let error = $state('');
	// Just finished (a log reached 100%): show picks for what's next here.
	let finished = $state(false);

	Promise.all([getBook(id), listLogs(id)])
		.then(([b, l]) => {
			book = b;
			logs = l;
			// Start at the last logged value so + and − step from it (typing replaces it).
			entry = byPages ? percentToPage(previous, total) : previous;
		})
		.catch((e) => (error = (e as Error).message));

	// The last value logged on or before the chosen date.
	const previous = $derived.by(() => {
		const before = logs.filter((l) => l.logged_on <= (date ?? ''));
		if (before.length === 0) return book?.start_percent ?? 0;
		return Math.max(
			...before.filter((l) => l.logged_on === before[0].logged_on).map((l) => l.percent)
		);
	});

	const byPages = $derived(book?.track_by === 'pages' && !!book?.total_pages);
	const total = $derived(book?.total_pages ?? 0);
	const percent = $derived(entry === null ? null : byPages ? pageToPercent(entry, total) : entry);
	const invalid = $derived(entry === null || entry < 0 || (byPages ? entry > total : entry > 100));
	const lower = $derived(percent !== null && !invalid && percent < previous);
	const show = (p: number) => (byPages ? `page ${percentToPage(p, total)}` : pct(p));

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (invalid || !date) {
			error = byPages ? `Enter a page from 0 to ${total}.` : 'Enter a percent from 0 to 100.';
			return;
		}
		busy = true;
		error = '';
		try {
			const logId = await addLog(id, date, percent!);
			const when = date === localToday() ? '' : ` on ${formatDate(date)}`;
			const what = byPages ? `page ${entry} (${pct(percent)})` : pct(percent, 1);
			offerUndo(`Logged ${what}${when} · ${book?.title ?? ''}`, () => deleteLog(logId));
			// 100% finishes the book (database trigger): ask for picks right away.
			if (percent === 100 && book?.status !== 'finished') {
				await loadAppSettings();
				if (picksAvailable()) {
					finished = true;
					busy = false;
					requestPicks('finished', { finishedBookId: id });
					return;
				}
			}
			await goto('/');
		} catch (err) {
			error = (err as Error).message;
			busy = false;
		}
	}
</script>

<a class="back" href="/">← Back</a>

{#if finished && book}
	<h1 class="page-title">Finished {book.title}</h1>
	<p class="muted">Nice. Here's what you might read next.</p>
	<PicksBox heading="Read next" showMessage />
	<div class="done">
		<Button variant="primary" size="lg" fullWidth href="/" label="Done" />
	</div>
{:else if !book && !error}
	<Spinner label="Loading" />
{:else if book}
	<h1 class="page-title">{book.title}</h1>
	<p class="muted">
		Last logged: {show(previous)}{logs[0] ? ` on ${formatDate(logs[0].logged_on)}` : ''}
	</p>

	<form onsubmit={save}>
		<div class="big" use:selectOnTap>
			{#if byPages}
				<NumberInput
					id="percent"
					label="What page are you on?"
					adornment={`of ${total}`}
					size="lg"
					commitWhileTyping
					min={0}
					value={entry}
					onValueChange={(v) => (entry = v)}
					inputmode="numeric"
					autofocus
				/>
			{:else}
				<NumberInput
					id="percent"
					label="Where are you now?"
					adornment="%"
					size="lg"
					commitWhileTyping
					min={0}
					value={entry}
					onValueChange={(v) => (entry = v)}
					inputmode="decimal"
					autofocus
				/>
			{/if}
		</div>
		{#if byPages && entry !== null && !invalid}
			<p class="muted conversion">Page {entry} of {total} = <strong>{pct(percent, 1)}</strong></p>
		{:else if byPages && entry !== null && entry > total}
			<Alert variant="warning">The book has {total} pages.</Alert>
		{:else if !byPages && entry !== null && entry > 100}
			<Alert variant="warning">Percent can't be more than 100.</Alert>
		{/if}

		<DateField id="date" label="Date" bind:value={date} max={localToday()} />

		{#if lower}
			<Alert variant="warning">
				That's lower than your last log ({show(previous)}). You can still save it.
			</Alert>
		{/if}
		{#if percent === 100}
			<Alert variant="success">100% marks the book finished.</Alert>
		{/if}

		<Button
			type="submit"
			variant="primary"
			size="lg"
			fullWidth
			loading={busy}
			disabled={invalid}
			label="Save"
		/>
	</form>
{/if}

{#if error}<Alert variant="danger">{error}</Alert>{/if}

<style>
	.done {
		margin-top: 1.5rem;
	}
	.conversion {
		margin: 0;
		text-align: center;
	}
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	form {
		display: grid;
		gap: 1rem;
		margin-top: 1rem;
	}
	.big :global(.cinder-number-input),
	.big :global(input) {
		width: 100%;
	}
	.big :global(input) {
		font-size: 2.5rem;
		min-height: 4rem;
		text-align: center;
	}
</style>
