<script lang="ts">
	import type { ChartSeries } from '#lib/stats.ts';

	// Pages-read bars with a dashed average line. Tap (or focus) a bar to see its
	// number; tap it again, or elsewhere on the chart, to go back to the summary.
	let { data }: { data: ChartSeries } = $props();

	const W = 340; // viewBox width; the SVG scales to the column
	const H = 170;
	const top = 14;
	const bottom = 22; // room for axis labels
	const left = 2;
	const right = 2;
	const plotH = H - top - bottom;

	let selected = $state<number | null>(null);
	$effect(() => {
		void data;
		selected = null;
	});

	const max = $derived(Math.max(1, ...data.bars.map((b) => b.pages)));
	const step = $derived((W - left - right) / Math.max(data.bars.length, 1));
	// Thin gaps when there are many bars, so they don't vanish.
	const gap = $derived(Math.min(step * 0.3, data.bars.length > 20 ? 2 : 8));
	const y = (v: number) => top + plotH - (v / max) * plotH;
	const avgY = $derived(data.average !== null ? y(data.average) : null);

	const fmt = (n: number) => Math.round(n).toLocaleString();
	const per = $derived(data.unit === 'day' ? 'day' : data.unit === 'month' ? 'month' : 'year');
	const pick = (i: number) => (selected = selected === i ? null : i);
</script>

<div class="chart">
	<p class="readout" aria-live="polite">
		{#if selected !== null && data.bars[selected]}
			<strong>{fmt(data.bars[selected].pages)} pages</strong>
			<span class="muted">{data.bars[selected].name}</span>
		{:else}
			<strong>{fmt(data.total)} pages</strong>
			{#if data.average !== null}
				<span class="muted">avg {fmt(data.average)}/{per}</span>
			{/if}
		{/if}
	</p>

	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<svg
		viewBox="0 0 {W} {H}"
		role="group"
		aria-label="Pages read per {per}"
		onclick={(e) => {
			if (e.target === e.currentTarget) selected = null;
		}}
	>
		<line class="axis" x1={left} x2={W - right} y1={top + plotH} y2={top + plotH} />
		{#each data.bars as bar, i (bar.key)}
			{@const x = left + i * step + gap / 2}
			{@const w = Math.max(step - gap, 1)}
			<g
				class="bar"
				class:dim={selected !== null && selected !== i}
				role="button"
				tabindex="0"
				aria-label="{bar.name}: {fmt(bar.pages)} pages"
				aria-pressed={selected === i}
				onclick={() => pick(i)}
				onkeydown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						pick(i);
					}
				}}
			>
				<!-- Full-height hit area, so short and empty bars are easy to tap. -->
				<rect class="hit" x={left + i * step} y={top} width={step} height={plotH} />
				{#if bar.pages > 0}
					<rect {x} y={y(bar.pages)} width={w} height={top + plotH - y(bar.pages)} rx="2" />
				{/if}
			</g>
			{#if bar.label}
				<!-- Edge labels hug the chart's sides so they aren't cut off. -->
				{@const edge =
					data.bars.length > 7 && i === data.bars.length - 1
						? 'end'
						: data.bars.length > 7 && i === 0
							? 'start'
							: 'middle'}
				<text
					class="label"
					x={edge === 'end' ? W - right : edge === 'start' ? left : x + w / 2}
					y={H - 6}
					text-anchor={edge}
				>
					{bar.label}
				</text>
			{/if}
		{/each}
		{#if avgY !== null && data.average}
			<line class="avg" x1={left} x2={W - right} y1={avgY} y2={avgY} />
			<text class="avg-label" x={W - right} y={Math.max(avgY - 4, 10)} text-anchor="end">
				avg {fmt(data.average)}
			</text>
		{/if}
	</svg>
</div>

<style>
	.chart {
		display: grid;
		gap: 0.25rem;
	}
	.readout {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		min-height: 1.5rem;
		margin: 0;
	}
	.readout .muted {
		font-size: var(--cinder-text-sm);
	}
	svg {
		width: 100%;
		height: auto;
		overflow: visible;
		-webkit-tap-highlight-color: transparent;
	}
	.axis {
		stroke: var(--cinder-border-muted);
	}
	.bar {
		cursor: pointer;
		outline: none;
	}
	.bar rect:not(.hit) {
		fill: var(--cinder-accent-solid);
		transition: opacity 0.15s;
	}
	.bar.dim rect:not(.hit) {
		opacity: 0.35;
	}
	.bar:focus-visible rect:not(.hit) {
		stroke: var(--cinder-text-default);
		stroke-width: 1.5;
	}
	.hit {
		fill: transparent;
	}
	.label,
	.avg-label {
		fill: var(--cinder-text-muted);
		font-size: 10px;
	}
	.avg {
		stroke: var(--cinder-text-muted);
		stroke-dasharray: 4 3;
		pointer-events: none;
	}
	.avg-label {
		pointer-events: none;
		/* A halo in the page colour keeps it readable over the bars. */
		paint-order: stroke;
		stroke: var(--cinder-surface-canvas);
		stroke-width: 3px;
	}
</style>
