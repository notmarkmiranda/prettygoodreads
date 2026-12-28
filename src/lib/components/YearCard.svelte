<script lang="ts">
	// One Year in Pages card: an eyebrow, one big thing, a sentence. One accent
	// per card. The element is also what gets saved as a picture, so it carries
	// its own background and a small Good Pages footer.
	import type { CardCopy } from '#lib/yearCards.ts';
	import type { Reaction } from '#lib/recap.ts';
	import YearCover from './YearCover.svelte';

	let {
		card,
		year,
		accent = 1,
		drawable = null,
		reaction = null,
		onreact,
		node = $bindable()
	}: {
		card: CardCopy;
		year: number;
		/** 1 to 8: which Cinder chart series color is this card's accent. */
		accent?: number;
		/** While saving a picture: covers that can be drawn. */
		drawable?: Map<string, Blob> | null;
		/** Your 😀 / ☹️ on this card (saved recaps only). */
		reaction?: Reaction | null;
		/** Shows the reaction buttons; tapping the same one again clears it. */
		onreact?: (r: Reaction) => void;
		node?: HTMLElement;
	} = $props();

	const WALL_MAX = 24;
	const wall = $derived(card.books?.slice(0, WALL_MAX) ?? []);
	const more = $derived((card.books?.length ?? 0) - wall.length);
	// Long titles and names step down so they still fit.
	const bigSize = $derived(
		card.big.length > 40 ? 'xs' : card.big.length > 22 ? 's' : card.big.length > 12 ? 'm' : 'l'
	);
</script>

<article
	class="year-card"
	bind:this={node}
	style={`--accent: var(--cinder-chart-series-${accent})`}
	aria-roledescription="card"
>
	<div class="body">
		<p class="eyebrow">{card.eyebrow}</p>
		{#if card.book}
			<YearCover book={card.book} {drawable} size="lg" />
		{/if}
		<h2 class={`big ${bigSize}`}>{card.big}</h2>
		<p class="line">{card.line}</p>
		{#if card.detail}<p class="detail">{card.detail}</p>{/if}
		{#if wall.length}
			<div class="wall" class:dense={wall.length > 12}>
				{#each wall as b (b.id)}
					<YearCover book={b} {drawable} />
				{/each}
			</div>
			{#if more > 0}<p class="detail">and {more} more</p>{/if}
		{/if}
	</div>
	<footer>
		<span>Good Pages · {year}</span>
		{#if onreact}
			<!-- Not part of the saved picture; taps here don't change cards. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<span
				class="react"
				data-no-export
				role="group"
				aria-label="How was this card?"
				onclick={(e) => e.stopPropagation()}
				onpointerdown={(e) => e.stopPropagation()}
				onpointerup={(e) => e.stopPropagation()}
			>
				<button
					type="button"
					aria-label="Liked this card"
					aria-pressed={reaction === 'up'}
					class:on={reaction === 'up'}
					onclick={() => onreact('up')}
				>
					😀
				</button>
				<button
					type="button"
					aria-label="Didn't like this card"
					aria-pressed={reaction === 'down'}
					class:on={reaction === 'down'}
					onclick={() => onreact('down')}
				>
					☹️
				</button>
			</span>
		{/if}
	</footer>
</article>

<style>
	.year-card {
		position: relative;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		width: 100%;
		height: 100%;
		padding: 3.5rem 1.75rem 1.25rem;
		background: var(--cinder-surface-canvas);
		color: var(--cinder-text-default);
		border-top: 0.5rem solid var(--accent);
		overflow: hidden;
		/* Type scales with the card, not the window (the card is also the picture). */
		container-type: size;
	}
	.body {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: flex-start;
		gap: 0.9rem;
		min-height: 0;
	}
	.eyebrow {
		margin: 0;
		font-size: 0.85rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--cinder-text-muted);
	}
	.big {
		margin: 0;
		font-weight: 800;
		line-height: 1;
		letter-spacing: -0.02em;
		color: var(--accent);
		overflow-wrap: anywhere;
	}
	.big.l {
		font-size: clamp(3.5rem, 18cqi, 6rem);
	}
	.big.m {
		font-size: clamp(2.5rem, 12cqi, 4rem);
	}
	.big.s {
		font-size: clamp(1.9rem, 8cqi, 2.75rem);
	}
	.big.xs {
		font-size: clamp(1.5rem, 6cqi, 2rem);
	}
	.line {
		margin: 0;
		font-size: 1.35rem;
		font-weight: 600;
		line-height: 1.3;
		max-width: 24em;
	}
	.detail {
		margin: 0;
		font-size: 1rem;
		color: var(--cinder-text-muted);
	}
	.wall {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.4rem;
		width: 100%;
	}
	.wall.dense {
		grid-template-columns: repeat(6, 1fr);
	}
	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		min-height: 2rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--cinder-text-muted);
	}
	.react {
		display: flex;
		gap: 0.25rem;
	}
	.react button {
		border: 1px solid transparent;
		border-radius: 999px;
		background: none;
		font-size: 1.1rem;
		line-height: 1;
		padding: 0.3rem 0.45rem;
		cursor: pointer;
		opacity: 0.55;
		filter: grayscale(0.6);
	}
	.react button.on {
		opacity: 1;
		filter: none;
		border-color: var(--accent);
	}
</style>
