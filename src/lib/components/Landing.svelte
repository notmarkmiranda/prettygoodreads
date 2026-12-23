<script lang="ts">
	import SignIn from '#lib/components/SignIn.svelte';
	import { db } from '#lib/supabase.ts';

	// Marketing page: the home page for signed-out visitors, and /about for everyone.
	// "Sign in" swaps in the sign-in form in place (no route change, so it works offline
	// from the app shell). Signed-in readers get "Open Good Pages" instead.
	let { signedIn = false, skipToSignIn = false }: { signedIn?: boolean; skipToSignIn?: boolean } =
		$props();

	// The "New" section follows the admin AI switch (readable without signing in:
	// only that one value). Hidden until it loads, and if it can't be read.
	let aiOn = $state(false);
	(async () => {
		try {
			const { data, error } = await db().from('app_settings').select('ai_enabled').maybeSingle();
			aiOn = !error && data?.ai_enabled === true;
		} catch {
			aiOn = false;
		}
	})();

	let signingIn = $state(false);
	// Someone opening the installed app already knows what it is: go straight to sign-in.
	$effect.pre(() => {
		if (skipToSignIn) signingIn = true;
	});

	function showSignIn() {
		signingIn = true;
		scrollTo({ top: 0 });
	}

	// Real covers for the illustration, by Open Library cover ID (not rate-limited like
	// ISBN lookups). The warm block behind each image shows if a cover fails to load.
	const cover = (id: number) => `https://covers.openlibrary.org/b/id/${id}-M.jpg`;
	const upNext = [
		{ title: 'The Overstory', cover: 8758252 },
		{ title: 'Piranesi', cover: 10226290 },
		{ title: 'Braiding Sweetgrass', cover: 7281575 }
	];

	const features = [
		{
			icon: '✍️',
			title: 'Log pages in a tap',
			body: 'Type the page you reached and you’re done. Forgot yesterday? Backfill any day.'
		},
		{
			icon: '🎯',
			title: 'Goals that keep pace',
			body: 'Pick a finish date and Good Pages tells you today’s target page, and whether you’re ahead or behind.'
		},
		{
			icon: '📚',
			title: 'Up next, in order',
			body: 'Keep a ranked queue of what to read next. Move a book to any spot, or schedule when to start.'
		},
		{
			icon: '📈',
			title: 'Stats worth checking',
			body: 'Pages by day, month and year, with your average, plus monthly and yearly summaries.'
		},
		{
			icon: '😀',
			title: 'Rate with a face',
			body: 'Loved it, it was fine, or not for you. Three choices, no agonizing over stars.'
		},
		{
			icon: '🏆',
			title: 'Challenges',
			body: 'Count books, pages or a checklist of prompts, and see if you’re on track as you read.'
		},
		{
			icon: '💌',
			title: 'Recommend to friends',
			body: 'Send a book with a note. Share a link to any book, no account needed to open it.'
		},
		{
			icon: '📥',
			title: 'Bring your Goodreads',
			body: 'Import your Goodreads library, ratings included. Export your data any time.'
		}
	];
</script>

{#if signingIn}
	<main class="app">
		<SignIn />
		<p class="back">
			<button type="button" onclick={() => (signingIn = false)}>← About Good Pages</button>
		</p>
	</main>
{:else}
	<div class="landing">
		<header class="bar">
			<span class="brand">
				<img src="/icons/icon-192.png" alt="" width="32" height="32" />
				Good Pages
			</span>
			{#if signedIn}
				<a class="link" href="/">Open Good Pages</a>
			{:else}
				<button type="button" class="link" onclick={showSignIn}>Sign in</button>
			{/if}
		</header>

		<section class="hero">
			<div class="pitch">
				<h1>Read a little every day. Watch the pages add up.</h1>
				<p class="lede">
					Good Pages is a calm reading tracker for your phone. Log your page in a tap, see today’s
					target, and always know what you’re reading next.
				</p>
				<div class="ctas">
					{#if signedIn}
						<a class="btn primary" href="/">Open Good Pages</a>
					{:else}
						<button type="button" class="btn primary" onclick={showSignIn}>Get started</button>
						<button type="button" class="btn secondary" onclick={showSignIn}>Sign in</button>
					{/if}
				</div>
				<p class="fine">Free, no ads. Sign up with just your email.</p>
			</div>

			<div class="mock" aria-hidden="true">
				<div class="mock-card">
					<div class="mock-head">
						<img class="cover" src={cover(240973)} alt="" width="52" height="78" />
						<div>
							<p class="mock-title">Bird by Bird</p>
							<p class="mock-author">Anne Lamott</p>
							<span class="pill">Ahead</span>
						</div>
					</div>
					<div class="meter"><span style="width: 60%"></span></div>
					<p class="mock-meta">Page 142 of 238 · 60%</p>
					<div class="target">
						<span>Today’s target</span>
						<strong>page 150</strong>
						<em>8 pages to go</em>
					</div>
					<div class="mock-log">
						<span class="field">150</span>
						<span class="save">Log</span>
					</div>
				</div>
				<div class="mock-card small">
					<p class="mock-label">Up next</p>
					<ol>
						{#each upNext as b, i (b.title)}
							<li>
								<span class="rank">{i + 1}</span>
								<img src={cover(b.cover)} alt="" width="28" height="42" />
								<span>{b.title}</span>
							</li>
						{/each}
					</ol>
				</div>
			</div>
		</section>

		<section class="features" aria-labelledby="features-h">
			<h2 id="features-h">Everything a reader needs, nothing they don’t</h2>
			<ul>
				{#each features as f (f.title)}
					<li>
						<span class="icon" aria-hidden="true">{f.icon}</span>
						<h3>{f.title}</h3>
						<p>{f.body}</p>
					</li>
				{/each}
			</ul>
		</section>

		{#if aiOn}
			<section class="new" aria-labelledby="new-h">
				<h2 id="new-h">New in Good Pages</h2>
				<ul>
					<li>
						<span class="icon" aria-hidden="true">✨</span>
						<h3>Picks from your own reading</h3>
						<p>
							Three books to read next, each with a reason from what you've read and liked. Ask for
							something specific, like "under 300 pages".
						</p>
					</li>
					<li>
						<span class="icon" aria-hidden="true">📅</span>
						<h3>Your 2026 in Pages</h3>
						<p>Your reading year as a set of cards to tap through and share.</p>
					</li>
				</ul>
				<p class="more"><a href="/whats-new">See what's new →</a></p>
			</section>
		{/if}

		<section class="install">
			<h2>Lives on your home screen</h2>
			<p>
				Good Pages installs like an app on iPhone and Android: open it in your browser and choose
				<strong>Add to Home Screen</strong>. It works on your computer too.
			</p>
		</section>

		<section class="closing">
			<h2>Ready for your next good page?</h2>
			<p>Sign up with your email: no password, just a code.</p>
			<div class="ctas centered">
				{#if signedIn}
					<a class="btn primary" href="/">Open Good Pages</a>
				{:else}
					<button type="button" class="btn primary" onclick={showSignIn}>Get started</button>
					<button type="button" class="btn secondary" onclick={showSignIn}>Sign in</button>
				{/if}
			</div>
		</section>

		<footer>
			<span>Good Pages</span>
			<span>Book data from Open Library and Google Books</span>
		</footer>
	</div>
{/if}

<style>
	.landing {
		max-width: 64rem;
		margin: 0 auto;
		padding: calc(0.75rem + env(safe-area-inset-top)) calc(1rem + var(--safe-right))
			calc(2rem + env(safe-area-inset-bottom)) calc(1rem + var(--safe-left));
		color: var(--cinder-text);
	}

	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-block: 0.5rem;
	}
	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		font-weight: 700;
		font-size: 1.1rem;
	}
	.brand img {
		border-radius: 0.5rem;
	}

	button {
		font: inherit;
		cursor: pointer;
	}
	.link {
		text-decoration: none;
		background: none;
		border: 0;
		padding: 0.5rem 0.25rem;
		color: var(--cinder-accent-text);
		font-weight: 600;
	}

	.hero {
		display: grid;
		gap: 2.5rem;
		padding-block: 2.5rem 3rem;
		align-items: center;
	}
	h1 {
		margin: 0;
		font-size: clamp(2rem, 7vw, 3.25rem);
		line-height: 1.08;
		letter-spacing: -0.02em;
		text-wrap: balance;
	}
	.lede {
		margin: 1rem 0 0;
		font-size: 1.15rem;
		line-height: 1.5;
		color: var(--cinder-text-muted);
		max-width: 34rem;
	}
	.ctas {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 1.75rem;
	}
	.ctas.centered {
		justify-content: center;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 3rem;
		padding: 0 1.4rem;
		border-radius: var(--cinder-radius-control, 0.6rem);
		font-weight: 600;
		font-size: 1rem;
		text-decoration: none;
		border: 1px solid transparent;
	}
	.btn.primary {
		background: var(--cinder-accent-solid);
		color: var(--cinder-accent-contrast);
	}
	.btn.primary:hover {
		background: var(--cinder-accent-solid-hover);
	}
	.btn.secondary {
		background: var(--cinder-surface-raised);
		color: var(--cinder-text);
		border-color: var(--cinder-border-control);
	}
	.btn.secondary:hover {
		background: var(--cinder-surface-hover);
	}
	.fine {
		margin: 0.9rem 0 0;
		font-size: 0.9rem;
		color: var(--cinder-text-muted);
	}

	/* Illustration of the home screen, built in CSS so it stays sharp and themed. */
	.mock {
		display: grid;
		gap: 0.9rem;
		max-width: 24rem;
		width: 100%;
		justify-self: center;
	}
	.mock-card {
		background: var(--cinder-surface-raised);
		border: 1px solid var(--cinder-border-muted);
		border-radius: 1rem;
		padding: 1.1rem;
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.08);
	}
	.mock-card.small {
		margin-inline-start: 2.5rem;
		padding-block: 0.9rem;
	}
	.mock-head {
		display: flex;
		gap: 0.9rem;
		align-items: flex-start;
	}
	.cover {
		width: 3.25rem;
		height: auto;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: 0.3rem;
		background: linear-gradient(160deg, #c9763f, #7a3e1d);
		box-shadow: 0 2px 6px rgb(0 0 0 / 0.15);
		flex: none;
	}
	.mock-title {
		margin: 0;
		font-weight: 700;
	}
	.mock-author {
		margin: 0.1rem 0 0.4rem;
		color: var(--cinder-text-muted);
		font-size: 0.9rem;
	}
	.pill {
		display: inline-block;
		padding: 0.1rem 0.55rem;
		border-radius: 999px;
		font-size: 0.75rem;
		font-weight: 600;
		background: color-mix(in srgb, #2f8f4e 15%, transparent);
		color: #2f7a46;
	}
	.meter {
		margin-top: 1rem;
		height: 0.5rem;
		border-radius: 999px;
		background: var(--cinder-surface-inset);
		overflow: hidden;
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--cinder-accent-solid);
	}
	.mock-meta {
		margin: 0.4rem 0 0;
		font-size: 0.85rem;
		color: var(--cinder-text-muted);
	}
	.target {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem 0.5rem;
		margin-top: 0.9rem;
		padding: 0.6rem 0.75rem;
		border-radius: 0.6rem;
		background: var(--cinder-accent-background);
		font-size: 0.9rem;
	}
	.target span {
		color: var(--cinder-text-muted);
	}
	.target em {
		font-style: normal;
		color: var(--cinder-text-muted);
	}
	.mock-log {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.9rem;
	}
	.mock-log .field {
		flex: 1;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--cinder-border-control);
		border-radius: 0.5rem;
	}
	.mock-log .save {
		padding: 0.55rem 1rem;
		border-radius: 0.5rem;
		background: var(--cinder-accent-solid);
		color: var(--cinder-accent-contrast);
		font-weight: 600;
	}
	.mock-label {
		margin: 0 0 0.4rem;
		font-weight: 700;
		font-size: 0.9rem;
	}
	.mock ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
		font-size: 0.9rem;
	}
	.mock li {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}
	.mock li img {
		width: 1.75rem;
		height: auto;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: 0.2rem;
		background: var(--cinder-surface-inset);
	}
	.rank {
		width: 1rem;
		color: var(--cinder-text-muted);
		font-variant-numeric: tabular-nums;
	}

	h2 {
		margin: 0;
		font-size: clamp(1.4rem, 4.5vw, 1.9rem);
		letter-spacing: -0.01em;
		text-wrap: balance;
	}

	.features {
		padding-block: 2rem;
		border-top: 1px solid var(--cinder-border-muted);
	}
	.features ul {
		list-style: none;
		margin: 1.75rem 0 0;
		padding: 0;
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
	}
	.features li {
		padding: 1.1rem;
		border-radius: 0.9rem;
		background: var(--cinder-surface-raised);
		border: 1px solid var(--cinder-border-muted);
	}
	.icon {
		font-size: 1.5rem;
	}
	h3 {
		margin: 0.5rem 0 0.35rem;
		font-size: 1.05rem;
	}
	.features p {
		margin: 0;
		color: var(--cinder-text-muted);
		line-height: 1.5;
		font-size: 0.95rem;
	}

	.new {
		padding-block: 2rem;
		border-top: 1px solid var(--cinder-border-muted);
	}
	.new ul {
		list-style: none;
		margin: 1.25rem 0 0;
		padding: 0;
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
	}
	.new li {
		padding: 1.1rem;
		border-radius: 0.9rem;
		background: var(--cinder-accent-background);
		border: 1px solid var(--cinder-accent-border);
	}
	.new li p {
		margin: 0;
		color: var(--cinder-text-muted);
		line-height: 1.5;
		font-size: 0.95rem;
	}
	.more {
		margin: 1rem 0 0;
	}

	.install {
		margin-block: 1.5rem;
		padding: 1.5rem;
		border-radius: 1rem;
		background: var(--cinder-accent-background);
	}
	.install p {
		margin: 0.6rem 0 0;
		line-height: 1.55;
		max-width: 40rem;
	}

	.closing {
		text-align: center;
		padding-block: 3rem 2rem;
	}
	.closing p {
		margin: 0.6rem auto 0;
		color: var(--cinder-text-muted);
		max-width: 30rem;
		line-height: 1.5;
	}

	footer {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem;
		padding-top: 1.25rem;
		border-top: 1px solid var(--cinder-border-muted);
		font-size: 0.85rem;
		color: var(--cinder-text-muted);
	}

	.back {
		text-align: center;
	}
	.back button {
		background: none;
		border: 0;
		color: var(--cinder-accent-text);
		font-weight: 600;
		padding: 0.5rem;
	}

	/* Two columns from 40rem (640 pt): tablets in portrait (an iPad mini is 744 pt wide,
	   a foldable about the same) get the side-by-side hero, not the phone stack. */
	@media (min-width: 40rem) {
		.hero {
			grid-template-columns: 1.1fr 1fr;
			gap: 2rem;
			padding-block: 3rem;
		}
		h1 {
			font-size: clamp(2rem, 5.2vw, 3.25rem);
		}
		.mock {
			justify-self: end;
		}
	}
	@media (min-width: 64rem) {
		.hero {
			gap: 3rem;
			padding-block: 4rem;
		}
	}
</style>
