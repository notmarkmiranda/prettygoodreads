<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import NumberInput from '@lostgradient/cinder/number-input';
	import DatePicker from '@lostgradient/cinder/date-picker';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { getBook, listLogs, addLog, type Book, type Log } from '#lib/data.ts';
	import { localToday } from '#lib/progress.ts';
	import { formatDate, pct } from '#lib/format.ts';
	import { offerUndo } from '#lib/undo.svelte.ts';

	const id = page.params.id as string;

	let book = $state<Book | null>(null);
	let logs = $state<Log[]>([]);
	let percent = $state<number | null>(null);
	let date = $state<string | undefined>(localToday());
	let busy = $state(false);
	let error = $state('');

	Promise.all([getBook(id), listLogs(id)])
		.then(([b, l]) => {
			book = b;
			logs = l;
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

	const invalid = $derived(percent === null || percent < 0 || percent > 100);
	const lower = $derived(percent !== null && !invalid && percent < previous);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (invalid || !date) {
			error = 'Enter a percent from 0 to 100.';
			return;
		}
		busy = true;
		error = '';
		try {
			const logId = await addLog(id, date, percent!);
			const when = date === localToday() ? '' : ` on ${formatDate(date)}`;
			offerUndo(logId, `Logged ${pct(percent, 1)}${when} · ${book?.title ?? ''}`);
			await goto('/');
		} catch (err) {
			error = (err as Error).message;
			busy = false;
		}
	}
</script>

<a class="back" href="/">← Back</a>

{#if !book && !error}
	<Spinner label="Loading" />
{:else if book}
	<h1 class="page-title">{book.title}</h1>
	<p class="muted">
		Last logged: {pct(previous)}{logs[0] ? ` on ${formatDate(logs[0].logged_on)}` : ''}
	</p>

	<form onsubmit={save}>
		<div class="big">
			<NumberInput
				id="percent"
				label="Where are you now?"
				adornment="%"
				size="lg"
				commitWhileTyping
				min={0}
				max={100}
				value={percent}
				onValueChange={(v) => (percent = v)}
				inputmode="decimal"
				autofocus
			/>
		</div>

		<DatePicker id="date" label="Date" bind:value={date} max={localToday()} />

		{#if lower}
			<Alert variant="warning">
				That's lower than your last log ({pct(previous)}). You can still save it.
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
