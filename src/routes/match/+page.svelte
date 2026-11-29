<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Progress from '@lostgradient/cinder/progress';
	import Spinner from '@lostgradient/cinder/spinner';
	import { onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { db } from '#lib/supabase.ts';
	import {
		matchProgress,
		requestMatching,
		retryUnmatched,
		type MatchProgress
	} from '#lib/matchClient.ts';

	// Matching runs on the server (Edge Function), so the phone can lock or the
	// app can close. This page starts it and shows progress while it's open.
	const isbnsAdded = Number(page.url.searchParams.get('isbns') ?? 0);

	let progress = $state<MatchProgress | null>(null);
	let unmatched = $state<{ id: string; title: string }[]>([]);
	let error = $state('');
	let busy = $state(false);
	let timer: ReturnType<typeof setInterval> | undefined;

	async function refresh() {
		try {
			progress = await matchProgress();
			if (progress.noMatch && !progress.requested) {
				const { data } = await db()
					.from('books')
					.select('id,title')
					.is('cover_url', null)
					.not('ol_checked_at', 'is', null)
					.order('title')
					.limit(300);
				unmatched = data ?? [];
			}
		} catch (e) {
			error = (e as Error).message;
		}
	}
	refresh();

	// Poll while visible and work is in progress.
	$effect(() => {
		clearInterval(timer);
		if (progress?.requested) timer = setInterval(refresh, 5000);
		return () => clearInterval(timer);
	});
	onDestroy(() => clearInterval(timer));

	async function act(fn: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await fn();
			await refresh();
		} catch (e) {
			error = `Couldn't start: ${(e as Error).message}`;
		} finally {
			busy = false;
		}
	}

	const total = $derived(progress ? progress.pending + progress.noMatch + progress.covers : 0);
	const checked = $derived(progress ? total - progress.pending : 0);
	const minutes = (n: number) => Math.max(1, Math.round((n * 1.6) / 60));
</script>

<a class="back" href="/settings">← Settings</a>
<h1 class="page-title">Match books</h1>

<p class="muted intro">
	Finds covers and page counts on Open Library for books without a cover, using the ISBN when there
	is one. Only clear matches (same title and author) are saved; nothing you've set is overwritten.
</p>

{#if isbnsAdded > 0}<Alert variant="success">Added ISBNs to {isbnsAdded} books.</Alert>{/if}
{#if error}<Alert variant="warning">{error}</Alert>{/if}

{#if !progress && !error}
	<Spinner label="Loading" />
{:else if progress}
	<section class="panel">
		<div class="progress-row">
			<Progress value={checked} max={Math.max(total, 1)} ariaLabel="Books checked" />
			<strong>{checked} / {total}</strong>
		</div>
		<dl class="counts">
			<div>
				<dt>Have a cover</dt>
				<dd>{progress.covers}</dd>
			</div>
			<div>
				<dt>To check</dt>
				<dd>{progress.pending}</dd>
			</div>
			<div>
				<dt>No clear match</dt>
				<dd>{progress.noMatch}</dd>
			</div>
		</dl>

		{#if progress.requested}
			<p class="running">
				<Spinner size="sm" label="" />
				Finding covers in the background, about {minutes(progress.pending)} min left. You can close the
				app; it keeps going.
			</p>
		{:else if progress.pending > 0}
			<p>
				<strong>{progress.pending}</strong>
				{progress.pending === 1 ? 'book' : 'books'} to check, about {minutes(progress.pending)} min. It
				runs in the background, so you can close the app.
			</p>
			<Button
				variant="primary"
				size="lg"
				fullWidth
				loading={busy}
				label="Find covers"
				onclick={() => act(requestMatching)}
			/>
		{:else}
			<p class="muted">Every book has a cover or has been checked.</p>
		{/if}

		{#if progress.noMatch > 0 && !progress.requested}
			<Button
				variant="secondary"
				fullWidth
				loading={busy}
				label={`Retry ${progress.noMatch} without a clear match`}
				onclick={() => act(retryUnmatched)}
			/>
		{/if}
	</section>

	{#if unmatched.length && !progress.requested}
		<section>
			<h2>No clear match</h2>
			<p class="muted">Open a book and use Find cover to pick one yourself.</p>
			<ul class="skipped">
				{#each unmatched as s (s.id)}
					<li><a href={`/book/${s.id}`}>{s.title}</a></li>
				{/each}
			</ul>
		</section>
	{/if}
{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	.intro {
		margin: 0 0 1rem;
	}
	.panel {
		display: grid;
		gap: 1rem;
		padding: 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
		margin-bottom: 1.5rem;
	}
	.panel p {
		margin: 0;
	}
	.running {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.progress-row {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.75rem;
		align-items: center;
		font-variant-numeric: tabular-nums;
	}
	.counts {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
		margin: 0;
	}
	.counts dt {
		font-size: var(--cinder-text-xs);
		color: var(--cinder-text-muted);
	}
	.counts dd {
		margin: 0;
		font-weight: 700;
		font-size: 1.2rem;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}
	.skipped {
		display: grid;
		gap: 0.25rem;
		margin-top: 0.5rem;
		max-height: 20rem;
		overflow: auto;
	}
	.skipped a {
		color: inherit;
	}
</style>
