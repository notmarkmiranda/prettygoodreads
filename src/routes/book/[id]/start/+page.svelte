<script lang="ts">
	import { extrasToRow } from '#lib/tags.ts';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import BookForm, { type BookFormValue } from '#lib/components/BookForm.svelte';
	import { getBook, updateBook, type Book } from '#lib/data.ts';
	import { startReadingDefaults } from '#lib/holds.ts';
	import { localToday } from '#lib/progress.ts';
	import { settings, loadSettings } from '#lib/settings.svelte.ts';

	// Turns an up-next book into one you're reading: started today, 20-day goal,
	// and for a library hold a due date 21 days out. All editable before saving.
	const id = page.params.id as string;

	let book = $state<Book | null>(null);
	let form = $state<BookFormValue | null>(null);
	let busy = $state(false);
	let error = $state('');

	Promise.all([getBook(id), loadSettings()])
		.then(([b]) => {
			book = b;
			const d = startReadingDefaults(b, localToday(), settings.loan_days, settings.library_holds);
			form = {
				title: b.title,
				author: b.author ?? '',
				cover_url: b.cover_url,
				external_id: b.external_id,
				total_pages: b.total_pages,
				start_percent: d.start_percent,
				started_on: d.started_on,
				goal_type: d.goal_type,
				goal_date: d.goal_date,
				goal_pace: d.goal_pace,
				due_date: d.due_date,
				track_by: b.track_by,
				tags: b.tags,
				referred_by: b.referred_by ?? ''
			};
		})
		.catch((e) => (error = (e as Error).message));

	async function start(v: BookFormValue) {
		if (!book) return;
		busy = true;
		error = '';
		try {
			const d = startReadingDefaults(
				book,
				v.started_on,
				settings.loan_days,
				settings.library_holds
			);
			await updateBook(id, {
				...v,
				author: v.author.trim() || null,
				...extrasToRow(v),
				status: 'reading',
				hold_status: d.hold_status,
				hold_placed_on: d.hold_placed_on,
				hold_expected_on: d.hold_expected_on,
				hold_position: d.hold_position
			});
			await goto('/');
		} catch (e) {
			error = (e as Error).message;
			busy = false;
		}
	}
</script>

<a class="back" href={`/book/${id}`}>← Back</a>

{#if !form && !error}
	<Spinner label="Loading" />
{:else if form && book}
	<header class="head">
		{#if book.cover_url}<img class="cover" src={book.cover_url} alt="" />{/if}
		<div>
			<h1 class="page-title">Start reading</h1>
			<p class="muted">
				{settings.library_holds && book.hold_status
					? `Library loan: due date set ${settings.loan_days} days out, goal before that.`
					: 'Set your goal, then start.'}
			</p>
		</div>
	</header>
	<BookForm bind:value={form} submitLabel="Start reading" {busy} onsubmit={start} starting />
{/if}

{#if error}<Alert variant="danger">{error}</Alert>{/if}

<style>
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
		margin: -0.75rem 0 0;
	}
</style>
