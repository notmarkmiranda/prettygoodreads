<script lang="ts">
	import Input from '@lostgradient/cinder/input';

	// A date field that uses the browser's own date picker (iOS and Android show their
	// native one). It replaces Cinder's calendar popup, which drew over the page instead
	// of anchoring to the field on some devices. The value is an ISO date ("2026-12-22"),
	// or undefined while the field is empty.
	let {
		id,
		label,
		description,
		value = $bindable(),
		min,
		max,
		onValueChange
	}: {
		id: string;
		label: string;
		description?: string;
		value?: string;
		min?: string;
		max?: string;
		onValueChange?: (v: string | undefined) => void;
	} = $props();

	// Input holds a plain string; it mirrors `value` ('' when empty).
	let text = $state(value ?? '');
	$effect.pre(() => {
		const v = value ?? '';
		if (v !== text) text = v;
	});

	function sync(next: string) {
		text = next;
		const v = next || undefined;
		if (v !== value) {
			value = v;
			onValueChange?.(v);
		}
	}
</script>

<Input {id} {label} {description} type="date" {min} {max} value={text} onValueChange={sync} />
