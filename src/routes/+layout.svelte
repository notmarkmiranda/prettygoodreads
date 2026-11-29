<script lang="ts">
	import '@lostgradient/cinder/styles';
	import '../app.css';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<main class="app">
	{@render children()}
</main>
