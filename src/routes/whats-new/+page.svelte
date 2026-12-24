<script lang="ts">
	import { WHATS_NEW } from '#lib/whatsNew.ts';
	import { formatDate } from '#lib/format.ts';
	import { auth } from '#lib/auth.svelte.ts';
</script>

<svelte:head><title>What's new · Good Pages</title></svelte:head>

<article class="whats-new">
	<p class="back"><a href={auth.session ? '/settings' : '/about'}>← Back</a></p>
	<h1>What's new</h1>
	<ol>
		{#each WHATS_NEW as entry (entry.date + entry.title)}
			<li>
				<time datetime={entry.date}>{formatDate(entry.date)}</time>
				<h2>{entry.title}</h2>
				<ul>
					{#each entry.items as item (item)}
						<li>{item}</li>
					{/each}
				</ul>
			</li>
		{/each}
	</ol>
</article>

<style>
	.whats-new {
		max-width: 40rem;
		margin: 0 auto;
	}
	.back {
		margin: 0 0 0.5rem;
	}
	h1 {
		margin: 0 0 1rem;
	}
	ol {
		display: grid;
		gap: 1.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	time {
		color: var(--cinder-text-muted);
		font-size: 0.9rem;
	}
	h2 {
		margin: 0.15rem 0 0.35rem;
		font-size: 1.15rem;
	}
	ul {
		display: grid;
		gap: 0.35rem;
		margin: 0;
		padding-left: 1.2rem;
	}
</style>
