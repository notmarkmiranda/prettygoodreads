<script lang="ts">
	import Toggle from '@lostgradient/cinder/toggle';
	import NumberInput from '@lostgradient/cinder/number-input';
	import Button from '@lostgradient/cinder/button';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import { settings, loadSettings, saveSettings } from '#lib/settings.svelte.ts';
	import { auth, signOut } from '#lib/auth.svelte.ts';
	import Input from '@lostgradient/cinder/input';
	import { cleanName, nameFromEmail } from '#lib/names.ts';
	import { FEEDBACK_HREF } from '#lib/config.ts';
	import { version } from '$app/env';

	let error = $state('');
	// SvelteKit's version is the build timestamp; show it as a readable date.
	const buildLabel = /^\d{12,}$/.test(version)
		? new Date(Number(version)).toLocaleString(undefined, {
				dateStyle: 'medium',
				timeStyle: 'short'
			})
		: version;
	let saved = $state('');
	// Your name on recommendations; starts from your email until you set it.
	let nameDraft = $state('');
	loadSettings().then(
		() => (nameDraft = settings.display_name ?? nameFromEmail(auth.session?.user.email))
	);

	async function save(patch: Parameters<typeof saveSettings>[0], what: string) {
		error = '';
		saved = '';
		try {
			await saveSettings(patch);
			saved = what;
		} catch (e) {
			error = (e as Error).message;
		}
	}
</script>

<h1 class="page-title">Settings</h1>

{#if !settings.loaded}
	<Spinner label="Loading settings" />
{:else}
	<section>
		<h2>Your name</h2>
		<form
			class="name"
			onsubmit={(e) => {
				e.preventDefault();
				const display_name = cleanName(nameDraft);
				if (display_name) save({ display_name }, `Your name is now ${display_name}.`);
			}}
		>
			<Input
				id="display-name"
				label="Shown on books you recommend"
				description="People you send a book to see “Recommended by” this name."
				maxlength={60}
				bind:value={nameDraft}
			/>
			<Button
				type="submit"
				size="sm"
				variant="secondary"
				label="Save name"
				disabled={!cleanName(nameDraft) || cleanName(nameDraft) === settings.display_name}
			/>
		</form>
	</section>

	<section>
		<h2>Library holds</h2>
		<Toggle
			id="library-holds"
			label="Track library holds"
			description="Hold status, estimated wait and place in line on Up next books, a pinned Ready to borrow group, and a due date when you start a library book. For Libby and OverDrive. Turn off if you don't borrow from a library."
			descriptionPlacement="below"
			checked={settings.library_holds}
			onValueChange={(v) =>
				save({ library_holds: v }, v ? 'Library holds turned on.' : 'Library holds turned off.')}
		/>
		{#if settings.library_holds}
			<NumberInput
				id="loan-days"
				label="Loan length"
				adornment="days"
				description="Due date when you start a library book. The goal is set to finish a day earlier."
				value={settings.loan_days}
				min={1}
				max={60}
				onValueChange={(v) => {
					if (v && v >= 1 && v <= 60 && v !== settings.loan_days)
						save({ loan_days: v }, `Loan length set to ${v} days.`);
				}}
			/>
		{/if}
	</section>

	{#if !settings.isAdmin}
		<section>
			<h2>Privacy</h2>
			<Toggle
				id="allow-admin-view"
				label="Let the app's admin view my library"
				description="Read-only: they can see your books, progress and stats to help test and fix things, but can't change anything. Turn off any time."
				descriptionPlacement="below"
				checked={settings.allow_admin_view}
				onValueChange={(v) =>
					save(
						{ allow_admin_view: v },
						v ? 'The admin can now view your library.' : 'Admin viewing turned off.'
					)}
			/>
			{#if settings.admin_viewed_at}
				<p class="muted viewed">
					Last viewed {new Date(settings.admin_viewed_at).toLocaleString(undefined, {
						dateStyle: 'medium',
						timeStyle: 'short'
					})}
				</p>
			{/if}
		</section>
	{/if}

	{#if saved}<p class="saved" role="status">{saved}</p>{/if}
	{#if error}<Alert variant="danger">{error}</Alert>{/if}

	<section>
		<h2>Your data</h2>
		<p class="muted">
			Bring in your Goodreads shelves, find covers for books without one, or back everything up as a
			CSV.
		</p>
		<div class="row">
			<Button href="/import" variant="secondary" label="Import from Goodreads" />
			<Button href="/match" variant="secondary" label="Match books" />
			<Button href="/stats#backup" variant="ghost" label="Export CSV" />
		</div>
	</section>

	<section>
		<h2>Feedback</h2>
		<p class="muted">Something annoying, confusing or missing? Tell me, I read every note.</p>
		<div class="row">
			<Button href={FEEDBACK_HREF} variant="secondary" label="Send feedback" />
			<Button href="/welcome" variant="ghost" label="Welcome tour" />
			<Button href="/whats-new" variant="ghost" label="What's new" />
		</div>
	</section>

	{#if settings.isAdmin}
		<section>
			<h2>Admin</h2>
			<p class="muted">Usage across everyone using the app. Only you can see this.</p>
			<div class="row">
				<Button href="/admin" variant="secondary" label="Open admin dashboard" />
			</div>
		</section>
	{/if}

	<section>
		<h2>Account</h2>
		<p class="muted">Signed in as {auth.session?.user.email}</p>
		<Button variant="secondary" label="Sign out" onclick={signOut} />
	</section>

	<p class="muted about"><a href="/about">About Good Pages</a> · the page new visitors see</p>

	<!-- Which build this phone is running; the app caches itself for offline use. -->
	<p class="muted version">Version {buildLabel}</p>
{/if}

<style>
	section {
		display: grid;
		gap: 1rem;
		margin-bottom: 2rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	p {
		margin: 0;
	}
	.row {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	/* Wrap whole buttons onto the next line rather than squeezing their labels. */
	.row > :global(*) {
		flex-shrink: 0;
	}
	.viewed {
		margin-top: 0.5rem;
		font-size: var(--cinder-text-sm);
	}
	.name {
		display: grid;
		gap: 0.5rem;
		justify-items: start;
	}
	.name :global(.cinder-input),
	.name :global(.cinder-form-field) {
		width: 100%;
	}
	.version {
		font-size: var(--cinder-text-xs);
	}
	.saved {
		margin-bottom: 1rem;
		color: var(--cinder-status-success-text);
	}
</style>
