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
	import UndoToast from '#lib/components/UndoToast.svelte';
	import { loadSettings, resetSettings } from '#lib/settings.svelte.ts';
	import { resumeMatchingIfStalled } from '#lib/matchClient.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	startAuth();

	// Per-user settings (library holds flag) load once signed in, reset on sign-out.
	$effect(() => {
		if (auth.session) loadSettings().then(resumeMatchingIfStalled);
		else if (auth.ready) resetSettings();
	});

	const tabs = [
		{ href: '/', label: 'Reading' },
		{ href: '/add', label: 'Add book' },
		{ href: '/stats', label: 'Stats' }
	];

	const isActive = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

{#if !auth.ready}
	<div class="center"><Spinner label="Loading" /></div>
{:else if !auth.session}
	<main class="app"><SignIn /></main>
{:else}
	<main class="app with-tabs">
		{@render children()}
	</main>
	<UndoToast />
	<nav class="tabs" aria-label="Main">
		{#each tabs as tab (tab.href)}
			<a href={tab.href} aria-current={isActive(tab.href) ? 'page' : undefined}>{tab.label}</a>
		{/each}
	</nav>
{/if}
