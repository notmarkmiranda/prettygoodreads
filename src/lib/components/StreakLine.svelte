<script lang="ts">
	let { current, longest }: { current: number; longest: number } = $props();
</script>

<p class="streak">
	{#if current > 0}
		<strong>{current}-day streak</strong>
		<span class="muted">· longest {longest}</span>
	{:else if longest > 0}
		<span class="muted">No streak right now · longest {longest} days. Log today to start one.</span>
	{:else}
		<span class="muted">Log on consecutive days to build a streak.</span>
	{/if}
</p>

<style>
	.streak {
		margin: 0;
		font-size: var(--cinder-text-sm);
	}
</style>
