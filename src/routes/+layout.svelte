<script lang="ts">
	import '@lostgradient/cinder/styles';
	// Cinder 0.30.0's ConfirmDialog renders Modal, Tooltip, Callout and Skeleton by
	// importing their .svelte files directly, which skips their stylesheets. Load them
	// once here or confirm dialogs render unstyled (re-check after upgrading Cinder).
	import '@lostgradient/cinder/modal/styles';
	import '@lostgradient/cinder/tooltip/styles';
	import '@lostgradient/cinder/callout/styles';
	import '@lostgradient/cinder/skeleton/styles';
	import '@lostgradient/cinder/button/styles';
	import '@lostgradient/cinder/input/styles';
	import '../app.css';
	import Spinner from '@lostgradient/cinder/spinner';
	import { page } from '$app/state';
	import { auth, startAuth } from '#lib/auth.svelte.ts';
	import SignIn from '#lib/components/SignIn.svelte';
	import Landing from '#lib/components/Landing.svelte';
	import UndoToast from '#lib/components/UndoToast.svelte';
	import { applyViewedSettings, loadSettings, resetSettings } from '#lib/settings.svelte.ts';
	import { resumeMatchingIfStalled } from '#lib/matchClient.ts';
	import { startViewAs, stopViewAs, viewAs } from '#lib/viewAs.svelte.ts';
	import { actAs, clearActAs, isActingAs, stopActAs } from '#lib/actAs.svelte.ts';
	import { goto } from '$app/navigation';
	import Button from '@lostgradient/cinder/button';
	import { onMount } from 'svelte';
	import { startAppUpdates } from '#lib/appUpdate.ts';
	import { touchLastSeen } from '#lib/lastSeen.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	startAuth();

	// Reload into a new deploy automatically (see src/lib/appUpdate.ts).
	onMount(() => {
		startAppUpdates();
		// Coming back to the app counts as being seen (throttled in touchLastSeen).
		const onVisible = () => {
			if (document.visibilityState === 'visible' && auth.session && !acting) touchLastSeen();
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});

	// Acting as someone: a real session as them (see src/lib/actAs.svelte.ts).
	const acting = $derived(isActingAs(auth.session));
	// The borrowed session ended some other way (expired, signed out): forget it.
	// Only on a real sign-out: while Act as starts, the record is saved a moment
	// before the session switches, and clearing it then left no red bar or Exit.
	$effect(() => {
		if (auth.ready && actAs.current && !auth.session) clearActAs();
	});
	let exiting = $state(false);
	async function exitActAs() {
		exiting = true;
		await stopActAs();
		// Full reload so nothing of theirs stays in memory.
		location.assign('/admin');
	}

	// Per-user settings (library holds flag) load once signed in, reset on sign-out.
	$effect(() => {
		if (auth.session)
			loadSettings().then(async () => {
				// After a reload in View as: re-check access and use their settings.
				const t = viewAs.target;
				if (t) {
					try {
						applyViewedSettings(await startViewAs(t));
					} catch {
						await exitViewAs();
					}
				} else {
					resumeMatchingIfStalled();
					if (!acting) touchLastSeen();
				}
			});
		else if (auth.ready) {
			stopViewAs();
			resetSettings();
		}
	});

	async function exitViewAs() {
		stopViewAs();
		resetSettings();
		await loadSettings();
		await goto('/admin');
	}

	// Screens that only make changes aren't available while viewing someone.
	const writeOnly = (path: string) =>
		/^\/(add|import|match|settings|r)(\/|$)/.test(path) ||
		/^\/book\/[^/]+\/(log|start)(\/|$)/.test(path);

	// Lets CSS hide edit controls (.write-only) while viewing.
	$effect(() => {
		if (viewAs.target) document.documentElement.dataset.viewAs = '';
		else delete document.documentElement.dataset.viewAs;
	});

	const tabs = [
		{ href: '/', label: 'Reading' },
		{ href: '/add', label: 'Add book' },
		{ href: '/stats', label: 'Stats' }
	];

	// No Add book while viewing someone's library (read-only).
	const shownTabs = $derived(viewAs.target ? tabs.filter((t) => t.href !== '/add') : tabs);
	// Wide screens get a top bar instead of the bottom tabs, with room for Library and Settings.
	const topLinks = $derived([
		...shownTabs,
		{ href: '/library', label: 'Library' },
		...(viewAs.target ? [] : [{ href: '/settings', label: 'Settings' }])
	]);

	// The installed home-screen app, where signed-out people skip the pitch and sign in.
	const installed =
		typeof window !== 'undefined' &&
		(matchMedia('(display-mode: standalone)').matches ||
			(navigator as Navigator & { standalone?: boolean }).standalone === true);

	// The welcome flow runs full-bleed, without the tab bar or top nav.
	const bare = $derived(page.url.pathname === '/welcome');

	const isActive = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

{#if !auth.ready}
	<div class="center"><Spinner label="Loading" /></div>
{:else if page.url.pathname === '/about' || (!auth.session && page.url.pathname === '/')}
	<Landing
		signedIn={!!auth.session}
		skipToSignIn={!auth.session && installed && page.url.pathname === '/'}
	/>
{:else if !auth.session && page.url.pathname === '/whats-new'}
	<!-- Public, so the marketing page can link to it. -->
	<main class="app">{@render children()}</main>
{:else if !auth.session}
	<main class="app"><SignIn /></main>
{:else}
	{#if acting && actAs.current}
		<div class="view-as acting" role="status">
			<span>Acting as <strong>{actAs.current.email}</strong> · changes are real</span>
			<Button size="sm" variant="secondary" label="Exit" loading={exiting} onclick={exitActAs} />
		</div>
	{:else if viewAs.target}
		<div class="view-as" role="status">
			<span>Viewing <strong>{viewAs.target.email}</strong> · read-only</span>
			<Button size="sm" variant="secondary" label="Exit" onclick={exitViewAs} />
		</div>
	{/if}
	{#if !bare}
		<header class="topnav" class:acting>
			<div class="topnav-in">
				<a class="brand" href="/">Good Pages</a>
				<nav aria-label="Main">
					{#each topLinks as link (link.href)}
						<a href={link.href} aria-current={isActive(link.href) ? 'page' : undefined}>
							{link.label}
						</a>
					{/each}
				</nav>
			</div>
		</header>
	{/if}
	<main class="app" class:with-tabs={!bare} class:viewing={!!viewAs.target}>
		{#if viewAs.target && writeOnly(page.url.pathname)}
			<p class="muted blocked">
				This screen makes changes, so it's not available while viewing someone's library.
				<a href="/">Back to their books</a>
			</p>
		{:else}
			{@render children()}
		{/if}
	</main>
	<UndoToast />
	{#if !bare}
		<nav class="tabs" aria-label="Main">
			{#each shownTabs as tab (tab.href)}
				<a href={tab.href} aria-current={isActive(tab.href) ? 'page' : undefined}>{tab.label}</a>
			{/each}
		</nav>
	{/if}
{/if}
