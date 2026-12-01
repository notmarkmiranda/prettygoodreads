<script lang="ts">
	import Alert from '@lostgradient/cinder/alert';
	import { goto } from '$app/navigation';
	import ChallengeForm, { type ChallengeFormValue } from '#lib/components/ChallengeForm.svelte';
	import { blankChallengeForm, draftToPrompt, formToChallenge } from '#lib/challengeForm.ts';
	import { createChallenge } from '#lib/data.ts';
	import { localToday } from '#lib/progress.ts';

	let value = $state<ChallengeFormValue>(blankChallengeForm(localToday()));
	let busy = $state(false);
	let error = $state('');

	async function save(v: ChallengeFormValue) {
		busy = true;
		error = '';
		try {
			const id = await createChallenge(
				formToChallenge(v),
				v.kind === 'checklist' ? v.prompts.map(draftToPrompt) : []
			);
			await goto(`/challenges/${id}`, { replace: true });
		} catch (e) {
			error = (e as Error).message;
			busy = false;
		}
	}
</script>

<a class="back" href="/challenges">← Challenges</a>
<h1 class="page-title">New challenge</h1>

<ChallengeForm bind:value submitLabel="Create challenge" {busy} onsubmit={save} />
{#if error}<Alert variant="danger">{error}</Alert>{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
</style>
