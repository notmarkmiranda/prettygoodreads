<script lang="ts">
	import GoodreadsImport from '#lib/components/GoodreadsImport.svelte';
</script>

<a class="back" href="/settings">← Settings</a>
<h1 class="page-title">Import from Goodreads</h1>

<GoodreadsImport />

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
</style>
