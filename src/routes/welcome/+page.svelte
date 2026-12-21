<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import Alert from '@lostgradient/cinder/alert';
	import { goto } from '$app/navigation';
	import GoodreadsImport from '#lib/components/GoodreadsImport.svelte';
	import { auth } from '#lib/auth.svelte.ts';
	import { settings, loadSettings, saveSettings } from '#lib/settings.svelte.ts';
	import { cleanName, nameFromEmail } from '#lib/names.ts';
	import { markWelcomeDone } from '#lib/onboarding.ts';
	import { FEEDBACK_HREF } from '#lib/config.ts';

	const STEPS = 4;
	let step = $state(0);
	let nameDraft = $state('');
	let error = $state('');
	let saving = $state(false);
	let imported = $state(false);

	// Start from the saved name, else a tidied version of the email.
	loadSettings().then(
		() => (nameDraft = settings.display_name ?? nameFromEmail(auth.session?.user.email))
	);

	const FEATURES = [
		{
			icon: '✍️',
			title: 'Log pages in a tap',
			body: 'Type the page you reached and you’re done. Backfill any day.'
		},
		{
			icon: '🎯',
			title: 'Goals that keep pace',
			body: 'Pick a finish date and see today’s target page, and whether you’re ahead.'
		},
		{
			icon: '📚',
			title: 'Up next, in order',
			body: 'A ranked queue of what to read next. Move a book to any spot.'
		},
		{
			icon: '😀',
			title: 'Rate with a face',
			body: 'Loved it, it was fine, or not for you. No agonizing over stars.'
		},
		{
			icon: '📈',
			title: 'Stats and challenges',
			body: 'Pages by day, month and year, plus yearly reading challenges.'
		}
	];

	function leave() {
		markWelcomeDone();
		void goto('/', { replaceState: true });
	}

	async function next() {
		error = '';
		if (step === 0) {
			const display_name = cleanName(nameDraft);
			if (display_name && display_name !== settings.display_name) {
				saving = true;
				try {
					await saveSettings({ display_name });
				} catch (e) {
					error = (e as Error).message;
					saving = false;
					return;
				}
				saving = false;
			}
		}
		step = Math.min(step + 1, STEPS - 1);
		scrollTo({ top: 0 });
	}
	function back() {
		step = Math.max(step - 1, 0);
		scrollTo({ top: 0 });
	}
</script>

<div class="welcome">
	<header>
		<p class="progress" aria-label={`Step ${step + 1} of ${STEPS}`}>
			{#each Array(STEPS) as _, i (i)}
				<span class="dot" class:on={i <= step}></span>
			{/each}
		</p>
		{#if step < STEPS - 1}
			<button type="button" class="skip" onclick={leave}>Skip setup</button>
		{/if}
	</header>

	{#if step === 0}
		<h1>Welcome to Good Pages 👋</h1>
		<p class="lede">
			A calm place to track what you read. Let’s get you set up, it takes about two minutes.
		</p>
		<form
			onsubmit={(e) => {
				e.preventDefault();
				void next();
			}}
		>
			<Input
				id="welcome-name"
				label="What should we call you?"
				description="Shown on books you recommend to friends. You can change it any time in Settings."
				maxlength={60}
				bind:value={nameDraft}
			/>
			{#if error}<Alert variant="danger">{error}</Alert>{/if}
			<Button
				type="submit"
				variant="primary"
				size="lg"
				fullWidth
				loading={saving}
				label="Continue"
			/>
		</form>
	{:else if step === 1}
		<h1>What you can do</h1>
		<ul class="features">
			{#each FEATURES as f (f.title)}
				<li>
					<span class="icon" aria-hidden="true">{f.icon}</span>
					<div>
						<strong>{f.title}</strong>
						<p class="muted">{f.body}</p>
					</div>
				</li>
			{/each}
		</ul>
		<Button variant="primary" size="lg" fullWidth label="Continue" onclick={next} />
	{:else if step === 2}
		<h1>Bring your Goodreads library</h1>
		<p class="lede">
			Your books, shelves and ratings come with you, so you don’t start from zero. Already know you
			don’t want to? Skip it and add books as you go.
		</p>
		<GoodreadsImport
			onDone={() => {
				imported = true;
				step = 3;
				scrollTo({ top: 0 });
			}}
		/>
		<Button variant="ghost" fullWidth label="Skip, I’ll add books myself" onclick={next} />
	{:else}
		<h1>{imported ? 'Your library is in 🎉' : 'You’re all set'}</h1>
		<p class="lede">
			{imported
				? 'Covers fill in over the next few minutes. Pick a book to start reading and Good Pages will track your pages.'
				: 'Add your first book and start logging pages.'}
		</p>
		<ul class="tips">
			<li>
				<strong>Put it on your Home Screen.</strong>
				<span class="muted">
					On iPhone: Share → Add to Home Screen. On Android: the browser menu → Install app.
				</span>
			</li>
			<li>
				<strong>Tell me what’s annoying.</strong>
				<span class="muted">
					You’re early, so feedback really shapes this.
					<a href={FEEDBACK_HREF}>Send feedback</a> any time, or find it in Settings.
				</span>
			</li>
		</ul>
		<Button variant="primary" size="lg" fullWidth label="Open Good Pages" onclick={leave} />
		{#if !imported}
			<Button variant="ghost" fullWidth label="Add a book" href="/add" onclick={markWelcomeDone} />
		{/if}
	{/if}

	{#if step > 0 && step < STEPS - 1}
		<p class="back"><button type="button" onclick={back}>← Back</button></p>
	{/if}
</div>

<style>
	.welcome {
		display: grid;
		gap: 1rem;
		padding-block: 0.5rem 2rem;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 2.5rem;
	}
	.progress {
		display: flex;
		gap: 0.4rem;
		margin: 0;
	}
	.dot {
		width: 2rem;
		height: 0.3rem;
		border-radius: 999px;
		background: var(--cinder-border-muted);
	}
	.dot.on {
		background: var(--cinder-accent-solid);
	}
	.skip,
	.back button {
		border: 0;
		background: none;
		padding: 0.5rem 0.25rem;
		color: var(--cinder-text-muted);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	h1 {
		margin: 0;
		font-size: clamp(1.6rem, 6vw, 2rem);
		line-height: 1.15;
		text-wrap: balance;
	}
	.lede {
		margin: 0;
		font-size: 1.05rem;
		line-height: 1.5;
		color: var(--cinder-text-muted);
	}
	form {
		display: grid;
		gap: 1rem;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.features {
		display: grid;
		gap: 0.75rem;
	}
	.features li {
		display: flex;
		gap: 0.9rem;
		align-items: flex-start;
		padding: 0.9rem 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.9rem;
		background: var(--cinder-surface-raised);
	}
	.icon {
		font-size: 1.5rem;
		line-height: 1.2;
	}
	.features p {
		margin: 0.15rem 0 0;
		font-size: var(--cinder-text-sm);
	}
	.tips {
		display: grid;
		gap: 0.9rem;
	}
	.tips li {
		display: grid;
		gap: 0.2rem;
		padding: 0.9rem 1rem;
		border-radius: 0.9rem;
		background: var(--cinder-surface-raised);
		border: 1px solid var(--cinder-border-muted);
	}
	.back {
		margin: 0;
	}
</style>
