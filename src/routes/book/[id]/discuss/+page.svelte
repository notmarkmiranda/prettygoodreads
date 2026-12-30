<script lang="ts">
	import Button from '@lostgradient/cinder/button';
	import Badge from '@lostgradient/cinder/badge';
	import Alert from '@lostgradient/cinder/alert';
	import Spinner from '@lostgradient/cinder/spinner';
	import Textarea from '@lostgradient/cinder/textarea';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { getBook, listProgress, type Book, type ProgressRow } from '#lib/data.ts';
	import { currentPercent } from '#lib/progress.ts';
	import { appSettings, loadAppSettings } from '#lib/appSettings.svelte.ts';
	import { viewing } from '#lib/viewAs.svelte.ts';
	import {
		discussAvailable,
		discussions,
		openDiscussion,
		reactToMessage,
		sendMessage
	} from '#lib/discussFlow.svelte.ts';
	import {
		discussPercent,
		GROUNDED_NOTE,
		MAX_MESSAGE_LENGTH,
		openQuestions,
		spoilerLabel
	} from '#lib/discuss.ts';

	// A book club conversation about one book with the agent (see discuss.ts).
	// Everything the agent or reader wrote is shown as plain text.

	const id = page.params.id as string;

	let book = $state<Book | null>(null);
	let days = $state<ProgressRow[]>([]);
	let error = $state('');
	let ready = $state(false);
	let text = $state('');
	let list = $state<HTMLElement | null>(null);

	const d = $derived(discussions[id]);
	const available = $derived(ready && appSettings.ai_enabled && discussAvailable());
	// Your progress as the app sees it (the same as the agent's get_library_book).
	const progress = $derived(book ? discussPercent(book.status, currentPercent(book, days)) : 0);
	// The agent's limit once it has answered this visit; until then, your progress.
	const limit = $derived(d?.spoilerLimit ?? progress);
	const questions = $derived(d && !d.thinking ? openQuestions(d.messages) : []);

	async function load() {
		try {
			[book, days] = await Promise.all([getBook(id), listProgress([id])]);
			await loadAppSettings();
			ready = true;
			if (discussAvailable()) openDiscussion(id, progress);
		} catch (e) {
			error = (e as Error).message;
		}
	}
	load();

	async function send(message: string) {
		if (!message.trim() || d?.thinking) return;
		// A tapped question leaves what you were typing alone.
		if (message === text) text = '';
		await sendMessage(id, message);
		// A failed send puts the text back.
		if (discussions[id]?.draft && !text.trim()) text = discussions[id].draft;
	}

	function onkeydown(e: KeyboardEvent) {
		// Enter sends; Shift+Enter is a new line.
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			send(text);
		}
	}

	// Keep the newest message in view.
	$effect(() => {
		void d?.messages.length;
		void d?.thinking;
		tick().then(() => list?.lastElementChild?.scrollIntoView({ block: 'nearest' }));
	});
</script>

<a class="back" href={`/book/${id}`}>← Back</a>

{#if !book && !error}
	<Spinner label="Loading" />
{:else if book}
	<header class="head">
		{#if book.cover_url}<img class="cover" src={book.cover_url} alt="" />{/if}
		<div>
			<h1 class="page-title">Discuss</h1>
			<p class="muted">{book.title}{book.author ? ` · ${book.author}` : ''}</p>
		</div>
	</header>

	{#if viewing()}
		<Alert variant="info">Discuss isn't available while viewing someone's library.</Alert>
	{:else if ready && !available}
		<Alert variant="info">Discuss isn't available right now.</Alert>
	{:else if ready}
		<p class="limit"><Badge variant="neutral">{spoilerLabel(limit)}</Badge></p>
		{#if d?.grounded}<p class="note">{GROUNDED_NOTE}</p>{/if}

		{#if !d?.loaded && !d?.error}<Spinner label="Loading the conversation" />{/if}
		<ol class="messages" bind:this={list} aria-live="polite">
			{#each d?.messages ?? [] as m, i (i)}
				<li class={['msg', m.role]}>
					<span class="who">{m.role === 'agent' ? 'Book club' : 'You'}</span>
					<p class="text">{m.text}</p>
					{#if m.questions?.length && i < (d?.messages.length ?? 0) - 1}
						<ul class="past-questions">
							{#each m.questions as q (q)}<li>{q}</li>{/each}
						</ul>
					{/if}
					{#if m.role === 'agent'}
						<div class="reactions">
							<button
								type="button"
								class={['react', m.reaction === 'up' && 'chosen']}
								aria-label="Good reply"
								aria-pressed={m.reaction === 'up'}
								onclick={() => reactToMessage(id, i, 'up')}
							>
								👍
							</button>
							<button
								type="button"
								class={['react', m.reaction === 'down' && 'chosen']}
								aria-label="Not helpful"
								aria-pressed={m.reaction === 'down'}
								onclick={() => reactToMessage(id, i, 'down')}
							>
								👎
							</button>
						</div>
					{/if}
				</li>
			{/each}
			{#if d?.thinking}
				{#if d.pending}
					<li class="msg reader">
						<span class="who">You</span>
						<p class="text">{d.pending}</p>
					</li>
				{/if}
				<li class="msg agent thinking">
					<Spinner size="sm" label="Thinking" />
					<span class="muted">
						{d.pending !== null
							? 'Thinking…'
							: d.messages.length
								? 'Catching up on where you are…'
								: 'Getting the book club started…'}
					</span>
				</li>
			{/if}
		</ol>

		{#if questions.length}
			<div class="questions">
				<p class="muted hint">Tap a question to talk about it, or write your own.</p>
				{#each questions as q (q)}
					<button type="button" class="question" onclick={() => send(q)}>{q}</button>
				{/each}
			</div>
		{/if}

		{#if d?.error}
			<Alert variant="warning">
				{d.error}
				{#if !d.messages.length && !d.thinking}
					<div class="retry">
						<Button
							size="sm"
							variant="secondary"
							label="Try again"
							onclick={() => openDiscussion(id, progress)}
						/>
					</div>
				{/if}
			</Alert>
		{/if}

		{#if d?.messages.length}
			<form
				class="compose"
				onsubmit={(e) => {
					e.preventDefault();
					send(text);
				}}
			>
				<Textarea
					id="discuss-message"
					label="Your thoughts"
					rows={3}
					maxlength={MAX_MESSAGE_LENGTH}
					bind:value={text}
					{onkeydown}
				/>
				<Button
					type="submit"
					variant="primary"
					label="Send"
					loading={d.thinking}
					disabled={d.thinking || !text.trim()}
				/>
			</form>
			<p class="muted small">
				Replies can take up to a minute. You can leave; the reply is saved here when it arrives.
			</p>
		{/if}
	{/if}
{/if}

{#if error}<Alert variant="danger">{error}</Alert>{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	.head {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
		margin-bottom: 0.5rem;
	}
	.head p {
		margin: -0.75rem 0 0.5rem;
	}
	.cover {
		width: 3.5rem;
	}
	.limit {
		margin: 0 0 0.5rem;
	}
	.note {
		margin: 0 0 0.75rem;
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
		font-style: italic;
	}
	.messages {
		list-style: none;
		margin: 0 0 1rem;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
	.msg {
		max-width: 90%;
		padding: 0.6rem 0.8rem;
		border-radius: 0.75rem;
		background: var(--cinder-surface-muted, rgba(127, 127, 127, 0.1));
	}
	.msg.reader {
		justify-self: end;
		background: var(--cinder-surface-accent, rgba(80, 120, 255, 0.12));
	}
	.who {
		display: block;
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
		margin-bottom: 0.15rem;
	}
	.text {
		margin: 0;
		/* Plain text: keep the writer's line breaks. */
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.past-questions {
		margin: 0.4rem 0 0;
		padding-left: 1.1rem;
	}
	.reactions {
		display: flex;
		gap: 0.25rem;
		margin-top: 0.35rem;
	}
	.react {
		font: inherit;
		font-size: var(--cinder-text-sm);
		line-height: 1;
		padding: 0.3rem 0.45rem;
		border: 1px solid transparent;
		border-radius: 0.5rem;
		background: none;
		cursor: pointer;
		opacity: 0.55;
	}
	.react:hover {
		opacity: 0.9;
	}
	.react.chosen {
		opacity: 1;
		border-color: var(--cinder-border-muted);
		background: var(--cinder-surface-accent, rgba(80, 120, 255, 0.12));
	}
	.thinking {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.questions {
		display: grid;
		gap: 0.4rem;
		margin: 0 0 1rem;
	}
	.hint {
		margin: 0;
		font-size: var(--cinder-text-sm);
	}
	.question {
		text-align: left;
		font: inherit;
		color: inherit;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.6rem;
		background: none;
		cursor: pointer;
	}
	.question:hover {
		background: var(--cinder-surface-muted, rgba(127, 127, 127, 0.08));
	}
	.compose {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.retry {
		margin-top: 0.5rem;
	}
	.small {
		font-size: var(--cinder-text-sm);
	}
</style>
