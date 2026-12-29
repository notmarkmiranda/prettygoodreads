<script lang="ts">
	import Spinner from '@lostgradient/cinder/spinner';
	import EmptyState from '@lostgradient/cinder/empty-state';
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import BookCard from '#lib/components/BookCard.svelte';
	import UpNextShelf from '#lib/components/UpNextShelf.svelte';
	import HomeChallenges from '#lib/components/HomeChallenges.svelte';
	import PicksBox from '#lib/components/PicksBox.svelte';
	import YearReadyBanner from '#lib/components/YearReadyBanner.svelte';
	import { bannerYear, finishedSinceRecap, recapCutoff, sinceRecapText } from '#lib/yearInPages.ts';
	import { recapBannerReady } from '#lib/recap.ts';
	import { ensureRecap, recapState } from '#lib/recapFlow.svelte.ts';
	import { agentClient } from '#lib/agent.ts';
	import { appSettings, loadAppSettings } from '#lib/appSettings.svelte.ts';
	import { showPicks } from '#lib/picksFlow.svelte.ts';
	import { listBooks, listProgress, byBook, type Book, type ProgressRow } from '#lib/data.ts';
	import { formatDate } from '#lib/format.ts';
	import { undo } from '#lib/undo.svelte.ts';
	import { localToday } from '#lib/progress.ts';
	import RatingPicker from '#lib/components/RatingPicker.svelte';
	import { setRating } from '#lib/data.ts';
	import { goto } from '$app/navigation';
	import { viewing } from '#lib/viewAs.svelte.ts';
	import { actAs } from '#lib/actAs.svelte.ts';
	import { welcomeDone } from '#lib/onboarding.ts';
	import type { Rating } from '#lib/ratings.ts';

	let books = $state<Book[] | null>(null);
	let progress = $state(new Map<string, ProgressRow[]>());
	let error = $state('');

	async function load() {
		try {
			const all = await listBooks();
			const reading = all.filter((b) => b.status === 'reading');
			progress = byBook(await listProgress(reading.map((b) => b.id)));
			books = all;
			// A brand-new, empty library gets the welcome flow once (never when viewing or acting as someone).
			if (all.length === 0 && !welcomeDone() && !viewing() && !actAs.current)
				await goto('/welcome', { replaceState: true });
		} catch (e) {
			error = (e as Error).message;
		}
	}
	load();
	// Next-book picks (does nothing when AI is off or while viewing someone).
	showPicks();

	// Reload after an undo removes a log.
	let seenVersion = undo.version;
	$effect(() => {
		if (undo.version !== seenVersion) {
			seenVersion = undo.version;
			load();
		}
	});

	// Books you're reading now first; ones scheduled to start later after them, soonest first.
	const reading = $derived.by(() => {
		const all = books?.filter((b) => b.status === 'reading') ?? [];
		const today = localToday();
		const later = (b: Book) => b.started_on > today;
		return [
			...all.filter((b) => !later(b)),
			...all.filter(later).sort((a, b) => a.started_on.localeCompare(b.started_on))
		];
	});
	const upNext = $derived(books?.filter((b) => b.status === 'up_next') ?? []);
	// Rate straight from the list; put it back if saving fails.
	async function rateFinished(book: Book, r: Rating | null) {
		const before = book.rating;
		book.rating = r;
		try {
			await setRating(book.id, r);
		} catch (e) {
			book.rating = before;
			error = (e as Error).message;
		}
	}

	const finished = $derived(
		(books ?? [])
			.filter((b) => b.status === 'finished')
			.sort((a, b) => (b.finished_on ?? '').localeCompare(a.finished_on ?? ''))
			.slice(0, 5)
	);

	// "Your 2026 in Pages is ready": from the recap cutoff through January.
	// With AI off it shows at once (template copy). With AI on, the current
	// year's recap is built in the background on the first open after the
	// cutoff, and the banner waits until it's ready.
	loadAppSettings();
	ensureRecap().catch((e) => console.warn('Year in Pages recap', e));
	const recapYear = $derived(
		bannerYear(localToday(), appSettings.recap_cutoff_month, appSettings.recap_cutoff_day)
	);
	// Waits for the settings, so it doesn't flash before AI turns out to be on.
	const recapReady = $derived(
		!!recapYear &&
			appSettings.loaded &&
			recapBannerReady(
				recapYear,
				localToday(),
				appSettings.ai_enabled && agentClient.available,
				recapState.year === recapYear ? recapState.status : null
			)
	);
	// Only offer a recap once a book was finished in the year.
	const recapHasReading = $derived(
		!!recapYear &&
			!!books?.some(
				(b) =>
					b.status !== 'up_next' &&
					b.status === 'finished' &&
					b.finished_on?.startsWith(`${recapYear}-`)
			)
	);
	// "Since your recap: 2 more books finished", current year after the cutoff.
	const recapSince = $derived.by(() => {
		if (!recapYear || !books) return null;
		const cutoff = recapCutoff(
			recapYear,
			`${recapYear}-12-31`,
			appSettings.recap_cutoff_month,
			appSettings.recap_cutoff_day
		);
		const s = finishedSinceRecap(books, recapYear, cutoff, localToday());
		return s ? sinceRecapText(s).line : null;
	});
	const recapKey = (y: number) => `year-banner-hidden-${y}`;
	let recapDismissed = $state(false);
	$effect(() => {
		try {
			recapDismissed = !!recapYear && localStorage.getItem(recapKey(recapYear)) === '1';
		} catch {
			recapDismissed = false;
		}
	});
	function dismissRecap() {
		recapDismissed = true;
		try {
			if (recapYear) localStorage.setItem(recapKey(recapYear), '1');
		} catch {
			/* private mode: hidden for this visit only */
		}
	}
</script>

<header class="bar">
	<h1 class="page-title">Currently reading</h1>
	<nav class="bar-links desktop-hidden" aria-label="More">
		<Button variant="ghost" size="sm" href="/library" label="Library" />
		<span class="write-only">
			<Button variant="ghost" size="sm" href="/settings" label="Settings" />
		</span>
	</nav>
</header>

{#if error}
	<Alert variant="danger" heading="Couldn't load your books">{error}</Alert>
{:else if books === null}
	<div class="loading"><Spinner label="Loading books" /></div>
{:else}
	{#if reading.length === 0}
		<EmptyState
			title="Nothing in progress"
			description={upNext.length
				? 'Start something from your Up next shelf below.'
				: 'Add a book to start tracking.'}
			kind="first-use"
		>
			<span class="write-only">
				<Button href="/add?to=reading" variant="primary" label="Add a book" />
			</span>
		</EmptyState>
	{:else}
		<div class="cards">
			{#each reading as book (book.id)}
				<BookCard {book} days={progress.get(book.id) ?? []} onlogged={load} />
			{/each}
		</div>
	{/if}

	{#if recapYear && recapHasReading && recapReady && !recapDismissed}
		<YearReadyBanner year={recapYear} since={recapSince} ondismiss={dismissRecap} />
	{/if}

	<HomeChallenges {books} />

	<PicksBox dismissible onadded={load} />

	<UpNextShelf books={upNext} />

	{#if finished.length}
		<h2>Recently finished</h2>
		<ul class="finished">
			{#each finished as book (book.id)}
				<li>
					<span class="fin-title">
						<a href={`/book/${book.id}`}>{book.title}</a>
						<span class="muted">{formatDate(book.finished_on)}</span>
					</span>
					<span class="write-only">
						<RatingPicker stacked value={book.rating} onchange={(r) => rateFinished(book, r)} />
					</span>
				</li>
			{/each}
		</ul>
	{/if}
	<a class="all-books" href="/library">All books →</a>
{/if}

<style>
	.bar {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.bar-links {
		display: flex;
		gap: 0.25rem;
		flex: none;
	}
	.all-books {
		display: block;
		padding: 0.75rem 0;
		color: var(--cinder-accent-text);
		font-weight: 600;
		text-decoration: none;
	}
	.cards {
		display: grid;
		gap: 1rem;
	}
	.loading {
		display: grid;
		place-items: center;
		padding: 3rem;
	}
	h2 {
		margin: 2rem 0 0.5rem;
		font-size: 1.1rem;
	}
	.finished {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.finished li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--cinder-border-faint);
	}
	.finished li > .write-only {
		flex-shrink: 0;
	}
	.fin-title {
		display: grid;
		gap: 0.125rem;
		min-width: 0;
	}
	.finished a {
		color: inherit;
		text-decoration: none;
	}
</style>
