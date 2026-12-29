<script lang="ts">
	// "Your Year in Pages": full-screen cards, one per screen. Tap the right
	// side or swipe left for the next card, the left side for the previous one.
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { tick } from 'svelte';
	import Button from '@lostgradient/cinder/button';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import YearCard from '#lib/components/YearCard.svelte';
	import { loadYear, type LoadedYear } from '#lib/yearData.ts';
	import { yearCards } from '#lib/yearCards.ts';
	import { sinceRecapText } from '#lib/yearInPages.ts';
	import { cardToPng, fetchCovers, shareFileName, shareOrDownload } from '#lib/yearShare.ts';
	import { viewAs } from '#lib/viewAs.svelte.ts';
	import { appSettings, loadAppSettings } from '#lib/appSettings.svelte.ts';
	import { loadSettings, settings } from '#lib/settings.svelte.ts';
	import { ensureRecap } from '#lib/recapFlow.svelte.ts';
	import {
		applyRecapCopy,
		copyMode,
		toStoredCopy,
		toggleReaction,
		withFeedback,
		type Reaction,
		type RecapFeedback
	} from '#lib/recap.ts';
	import { listRecapFeedback, saveRecapFeedback } from '#lib/data.ts';

	const year = $derived(/^\d{4}$/.test(page.params.year ?? '') ? Number(page.params.year) : null);

	let loaded = $state<LoadedYear | null | undefined>(undefined);
	let error = $state('');
	let index = $state(0);
	let feedback = $state<RecapFeedback>({});

	// Builds this year's recap in the background if it's time (see recapFlow);
	// this visit keeps showing what it loaded.
	ensureRecap().catch((e) => console.warn('Year in Pages recap', e));

	$effect(() => {
		const y = year;
		loaded = undefined;
		error = '';
		index = 0;
		feedback = {};
		if (y === null) return;
		Promise.all([loadYear(y), loadAppSettings(), loadSettings()])
			.then(([r]) => {
				if (y !== year) return;
				loaded = r;
				if (r?.recap?.status === 'ready' && !viewAs.target)
					listRecapFeedback(y)
						.then((f) => y === year && (feedback = f))
						.catch(() => {});
			})
			.catch((e) => (error = (e as Error).message));
	});

	// The AI's copy, when the recap is ready and saved with some (contract C4).
	const aiCopy = $derived(
		loaded?.recap?.status === 'ready' && year !== null
			? toStoredCopy(loaded.recap.copy, year)
			: null
	);
	// AI off: template copy. The admin can compare with ?copy=template|ai.
	const mode = $derived(
		copyMode({
			aiOn: appSettings.ai_enabled,
			hasCopy: !!aiCopy,
			isAdmin: settings.isAdmin,
			param: page.url.searchParams.get('copy')
		})
	);
	const canCompare = $derived(settings.isAdmin && appSettings.ai_enabled && !!aiCopy);
	function switchCopy() {
		goto(`?copy=${mode === 'ai' ? 'template' : 'ai'}`, { replace: true, reset: false });
	}
	const cards = $derived.by(() => {
		if (!loaded) return [];
		const t = yearCards(loaded.facts);
		return mode === 'ai' ? applyRecapCopy(t, aiCopy) : t;
	});
	const card = $derived(cards[index]);
	// Books finished after the cutoff: a live line under the frozen recap,
	// outside the card so it's never in a shared picture.
	const since = $derived(loaded?.sinceRecap ? sinceRecapText(loaded.sinceRecap) : null);

	// 😀 / ☹️ per card and share counts, on your own saved recap only (the
	// feedback table hangs off it). Stored for the agent's feedback reports.
	const canReact = $derived(loaded?.recap?.status === 'ready' && !viewAs.target);
	async function react(r: Reaction) {
		if (!card || year === null) return;
		const id = card.id;
		const before = feedback;
		const reaction = toggleReaction(feedback[id]?.reaction, r);
		feedback = withFeedback(feedback, id, { reaction });
		try {
			await saveRecapFeedback(year, id, { reaction });
		} catch {
			feedback = before;
		}
	}
	async function countShare(id: NonNullable<typeof card>['id']) {
		if (!canReact || year === null) return;
		feedback = withFeedback(feedback, id, { share: true });
		try {
			await saveRecapFeedback(year, id, { shares: feedback[id]?.shares ?? 1 });
		} catch {
			/* a lost share count is fine */
		}
	}

	let cameFromApp = false;
	afterNavigate(({ from }) => {
		if (from) cameFromApp = true;
	});
	function close() {
		if (cameFromApp) history.back();
		else goto('/stats');
	}

	const next = () => (index = Math.min(index + 1, cards.length - 1));
	const prev = () => (index = Math.max(index - 1, 0));

	// Taps and swipes on the card area. Buttons stop their own clicks.
	let startX = 0;
	let startY = 0;
	let swiped = false;
	function onpointerdown(e: PointerEvent) {
		startX = e.clientX;
		startY = e.clientY;
		swiped = false;
	}
	function onpointerup(e: PointerEvent) {
		const dx = e.clientX - startX;
		if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - startY)) {
			swiped = true;
			if (dx < 0) next();
			else prev();
		}
	}
	function onclick(e: MouseEvent) {
		if (swiped) return;
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		if (e.clientX - r.left < r.width / 3) prev();
		else next();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') return close();
		if (!cards.length) return;
		// Space on a focused button or link presses it.
		const onControl = !!(e.target as HTMLElement | null)?.closest?.('button, a, input');
		if (e.key === 'ArrowRight' || (e.key === ' ' && !onControl)) {
			e.preventDefault();
			next();
		} else if (e.key === 'ArrowLeft') prev();
	}

	// Save or share the current card as a picture.
	let cardNode = $state<HTMLElement>();
	let drawable = $state<Map<string, Blob> | null>(null);
	let sharing = $state(false);
	let shareError = $state('');
	async function share() {
		if (!card || !cardNode || year === null) return;
		sharing = true;
		shareError = '';
		try {
			const urls = [card.book?.coverUrl, ...(card.books ?? []).slice(0, 24).map((b) => b.coverUrl)];
			// Covers that can't be drawn show their title in the picture.
			drawable = await fetchCovers(urls);
			await tick();
			const blob = await cardToPng(cardNode, drawable);
			const id = card.id;
			if (await shareOrDownload(blob, shareFileName(year, id), `My ${year} in Pages`))
				countShare(id);
		} catch (e) {
			shareError = (e as Error).message || 'Couldn’t save the picture.';
		} finally {
			drawable = null;
			sharing = false;
		}
	}
</script>

<svelte:window {onkeydown} />

<svelte:head><title>Your {year ?? ''} in Pages · Good Pages</title></svelte:head>

<div class="story" role="region" aria-label={`Your ${year ?? ''} in Pages`}>
	{#if year === null}
		<div class="message">
			<p>That isn't a year.</p>
			<Button variant="secondary" label="Back to Stats" href="/stats" />
		</div>
	{:else if error}
		<div class="message">
			<Alert variant="danger">{error}</Alert>
			<Button variant="secondary" label="Close" onclick={close} />
		</div>
	{:else if loaded === undefined}
		<div class="message"><Spinner label="Loading your year" /></div>
	{:else if !card}
		<div class="message">
			<h1>Your {year} in Pages</h1>
			<p class="muted">
				{loaded === null
					? `${year} hasn’t started yet.`
					: `Nothing finished or logged in ${year}${loaded.soFar ? ' yet' : ''}.`}
			</p>
			{#if since}
				<p class="muted">{since.line}: {since.titles}</p>
			{/if}
			<Button variant="secondary" label="Close" onclick={close} />
		</div>
	{:else}
		<div class="frame">
			<div class="top" data-no-export>
				<div class="segments" aria-hidden="true">
					{#each cards as c, i (c.id)}
						<span class="segment" class:done={i <= index}></span>
					{/each}
				</div>
				<div class="controls">
					<span class="where" aria-live="polite">
						{index + 1} of {cards.length}{#if loaded?.soFar}
							· so far{/if}{#if viewAs.target}
							· viewing {viewAs.target.email}{/if}
					</span>
					{#if canCompare}
						<Button
							size="sm"
							variant="ghost"
							label={mode === 'ai' ? 'AI copy' : 'Template copy'}
							title="Admin: switch between the AI's copy and the template copy"
							onclick={switchCopy}
						/>
					{/if}
					<Button size="sm" variant="ghost" label="Share" loading={sharing} onclick={share} />
					<Button size="sm" variant="ghost" label="Close" onclick={close} />
				</div>
			</div>
			<!-- Tap zones for pointer users; keyboard users have the arrow keys. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="stage" {onclick} {onpointerdown} {onpointerup}>
				{#key card.id}
					<YearCard
						{card}
						{year}
						accent={(index % 8) + 1}
						{drawable}
						reaction={feedback[card.id]?.reaction ?? null}
						onreact={canReact ? react : undefined}
						bind:node={cardNode}
					/>
				{/key}
			</div>
			{#if shareError}
				<div class="share-error" data-no-export><Alert variant="danger">{shareError}</Alert></div>
			{/if}
			{#if since}
				<div class="since" data-no-export>
					<span class="since-line">{since.line}</span>
					<span class="since-titles">{since.titles}</span>
				</div>
			{/if}
			<p class="sr-only">Use the left and right arrow keys to move between cards.</p>
		</div>
	{/if}
</div>

<style>
	.story {
		position: fixed;
		inset: 0;
		z-index: 30;
		background: var(--cinder-surface-canvas);
		color: var(--cinder-text-default);
		display: grid;
		place-items: center;
		padding: env(safe-area-inset-top) var(--safe-right) env(safe-area-inset-bottom) var(--safe-left);
	}
	.message {
		display: grid;
		gap: 1rem;
		justify-items: center;
		padding: 2rem;
		text-align: center;
	}
	.message h1 {
		margin: 0;
	}
	.message p {
		margin: 0;
	}
	/* Phone: the whole screen. Wider: a tall card in the middle. */
	.frame {
		position: relative;
		width: 100%;
		height: 100%;
		max-width: 30rem;
		max-height: 56rem;
		display: grid;
		grid-template-rows: 1fr auto;
	}
	@media (min-width: 48rem) {
		.frame {
			height: min(92dvh, 56rem);
			border: 1px solid var(--cinder-border-muted);
			border-radius: 1rem;
			overflow: hidden;
		}
	}
	.top {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		z-index: 2;
		padding: 0.9rem 1rem 0;
		display: grid;
		gap: 0.25rem;
	}
	.segments {
		display: flex;
		gap: 0.25rem;
	}
	.segment {
		flex: 1;
		height: 0.2rem;
		border-radius: 1rem;
		background: var(--cinder-border-muted);
	}
	.segment.done {
		background: var(--cinder-text-default);
	}
	.controls {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.where {
		margin-right: auto;
		font-size: 0.8rem;
		color: var(--cinder-text-muted);
	}
	.stage {
		height: 100%;
		min-height: 0;
		cursor: pointer;
		user-select: none;
		touch-action: pan-y;
	}
	.since {
		display: grid;
		gap: 0.1rem;
		padding: 0.6rem 1.75rem 0.75rem;
		border-top: 1px solid var(--cinder-border-muted);
		font-size: 0.85rem;
	}
	.since-line {
		font-weight: 700;
	}
	.since-titles {
		color: var(--cinder-text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.share-error {
		position: absolute;
		left: 1rem;
		right: 1rem;
		bottom: 3rem;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
