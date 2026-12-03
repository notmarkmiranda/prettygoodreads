<script lang="ts">
	import FormField from '@lostgradient/cinder/form-field';
	import TagInput from '@lostgradient/cinder/tag-input';
	import Input from '@lostgradient/cinder/input';
	import { listTags } from '#lib/data.ts';
	import { MAX_TAGS, MAX_TAG_LENGTH, normalizeTag, normalizeTags } from '#lib/tags.ts';
	import { suggestFor } from '#lib/subjects.ts';

	// Tags and "Recommended by", shared by the reading and Up next forms.
	interface Props {
		idPrefix: string;
		tags: string[];
		referred_by: string;
		/** The picked search result's subjects/categories, for "From the book" suggestions. */
		source?: { subjects?: string[]; categories?: string[] } | null;
	}
	let { idPrefix, tags = $bindable(), referred_by = $bindable(), source = null }: Props = $props();

	// Tags you've used on other books, offered as one-tap suggestions.
	let known = $state<string[]>([]);
	listTags()
		.then((t) => (known = t))
		.catch(() => (known = []));
	// From the book's subjects, in your spelling where you already have the tag.
	const fromBook = $derived(suggestFor(source, known, tags));
	const suggestions = $derived(
		known.filter((t) => !tags.includes(t) && !fromBook.includes(t)).slice(0, 12)
	);

	const setTags = (next: string[]) => (tags = normalizeTags(next));
</script>

<FormField
	id={`${idPrefix}-tags`}
	label="Tags"
	optional
	description="Press Enter or comma after each tag. Use them to filter your Library."
>
	<TagInput
		value={tags}
		onValueChange={setTags}
		max={MAX_TAGS}
		maxlength={MAX_TAG_LENGTH}
		commitOnSubmit
		autocapitalize="none"
		enterkeyhint="done"
		placeholder="e.g. book club, sci-fi"
		validate={(t) => (normalizeTag(t) ? true : 'Enter a tag')}
	/>
</FormField>
{#if fromBook.length}
	<div class="suggest" aria-label="Suggested from the book">
		<span class="from">From the book</span>
		{#each fromBook as t (t)}
			<button type="button" class="chip book" onclick={() => setTags([...tags, t])}>+ {t}</button>
		{/each}
	</div>
{/if}
{#if suggestions.length}
	<div class="suggest" aria-label="Your tags">
		{#each suggestions as t (t)}
			<button type="button" class="chip" onclick={() => setTags([...tags, t])}>+ {t}</button>
		{/each}
	</div>
{/if}

<Input
	id={`${idPrefix}-referred`}
	label="Recommended by"
	optional
	placeholder="Who told you about it?"
	maxlength={200}
	bind:value={referred_by}
/>

<style>
	.suggest {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin-top: -0.25rem;
	}
	.from {
		align-self: center;
		color: var(--cinder-text-muted);
		font-size: var(--cinder-text-xs);
	}
	.chip.book {
		border-style: solid;
		color: inherit;
	}
	.chip {
		padding: 0.25rem 0.625rem;
		border: 1px dashed var(--cinder-border-muted);
		border-radius: 999px;
		background: none;
		color: var(--cinder-text-muted);
		font: inherit;
		font-size: var(--cinder-text-sm);
		cursor: pointer;
	}
</style>
