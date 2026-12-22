<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import PinInput from '@lostgradient/cinder/pin-input';
	import Alert from '@lostgradient/cinder/alert';
	import { sendCode, verifyCode } from '#lib/auth.svelte.ts';
	import { CONTACT_EMAIL, OWNER_NAME } from '#lib/config.ts';

	let step = $state<'email' | 'code'>('email');
	let email = $state('');
	let code = $state('');
	let busy = $state(false);
	let error = $state('');
	// If sign-ups are switched off in Supabase, a new email gets a friendly note.
	let signupsClosed = $state(false);

	async function submitEmail(e: SubmitEvent) {
		e.preventDefault();
		if (!email.includes('@')) {
			error = 'Enter your email address.';
			return;
		}
		busy = true;
		error = '';
		signupsClosed = false;
		try {
			await sendCode(email);
			step = 'code';
		} catch (err) {
			const message = (err as Error).message;
			if (/signups? not allowed|user not found/i.test(message)) signupsClosed = true;
			else error = message;
		} finally {
			busy = false;
		}
	}

	async function submitCode(e?: SubmitEvent) {
		e?.preventDefault();
		if (code.length !== 6 || busy) return;
		busy = true;
		error = '';
		try {
			await verifyCode(email, code);
		} catch (err) {
			error = (err as Error).message;
			code = '';
		} finally {
			busy = false;
		}
	}
</script>

<section class="signin">
	<img src="/icons/icon-192.png" alt="" width="72" height="72" />
	<h1>Good Pages</h1>

	{#if step === 'email'}
		<form onsubmit={submitEmail}>
			<Input
				id="email"
				type="email"
				label="Email"
				bind:value={email}
				autocomplete="email"
				inputmode="email"
				size="lg"
				required
			/>
			<Button
				type="submit"
				variant="primary"
				size="lg"
				fullWidth
				loading={busy}
				label="Email me a code"
			/>
		</form>
	{:else}
		<form onsubmit={submitCode}>
			<p class="hint">
				We sent a 6-digit code to <strong>{email}</strong>. New here? The code creates your account.
			</p>
			<PinInput
				id="code"
				bind:value={code}
				length={6}
				mode="numeric"
				label="Code"
				autocomplete="one-time-code"
				onValueChange={(v) => {
					if (v.length === 6) submitCode();
				}}
			/>
			<Button type="submit" variant="primary" size="lg" fullWidth loading={busy} label="Sign in" />
			<Button
				variant="ghost"
				label="Use a different email"
				onclick={() => {
					step = 'email';
					code = '';
					error = '';
				}}
			/>
		</form>
	{/if}

	{#if signupsClosed}
		<Alert variant="info">
			New sign-ups are paused right now. Ask {OWNER_NAME} to add you:
			<a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Good Pages invite')}`}>
				{CONTACT_EMAIL}
			</a>
		</Alert>
	{/if}
	{#if error}
		<Alert variant="danger">{error}</Alert>
	{/if}
</section>

<style>
	.signin {
		display: grid;
		gap: 1rem;
		justify-items: center;
		padding-block: 15vh 2rem;
		text-align: center;
	}
	.signin img {
		border-radius: 1rem;
	}
	h1 {
		margin: 0;
		font-size: var(--cinder-text-xl);
	}
	form {
		display: grid;
		gap: 1rem;
		inline-size: 100%;
		max-inline-size: 22rem;
		text-align: start;
	}
	.hint {
		margin: 0;
		color: var(--cinder-text-muted);
	}
</style>
