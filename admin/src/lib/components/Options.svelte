<script lang="ts">
	// A few choices, one line each with what it does. The arrows are the browser's; `j` and `k` do the same, and Enter
	// goes on to the next field or the button: it never sends from a choice.
	type Option = { readonly value: string; readonly label: string; readonly about?: string };
	type Props = { name: string; label: string; options: readonly Option[]; value: string };
	let { name, label, options, value = $bindable() }: Props = $props();
	let box: HTMLFieldSetElement | undefined = $state();

	function onkeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || !(e.target instanceof HTMLInputElement)) return;
		const all = Array.from(box?.querySelectorAll<HTMLInputElement>('input') ?? []);
		if (e.key === 'j' || e.key === 'k') {
			e.preventDefault();
			const to = all[all.indexOf(e.target) + (e.key === 'j' ? 1 : -1)];
			to?.focus();
			to?.click();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const after = Array.from(e.target.form?.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, button') ?? []);
			after.slice(after.indexOf(all[all.length - 1]) + 1).find((el) => !(el as HTMLButtonElement).disabled)?.focus();
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<fieldset bind:this={box} {onkeydown}>
	<legend class="sr-only">{label}</legend>
	{#each options as o (o.value)}
		<label class="option">
			<input type="radio" {name} value={o.value} bind:group={value} />
			<span><span class="option-name">{o.label}</span>{#if o.about}<span class="what">{o.about}</span>{/if}</span>
		</label>
	{/each}
</fieldset>

<style>
	fieldset {
		margin: 0 -10px 12px;
		padding: 0;
		border: 0;
	}
	.option {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 8px 10px;
		border-radius: var(--radius);
		cursor: pointer;
	}
	.option:hover {
		background: var(--tint-hover);
	}
	.option:has(input:checked) {
		background: var(--accent-soft);
	}
	.option:has(input:focus-visible) {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	input {
		flex: none;
		width: 16px;
		height: 16px;
		min-height: 0;
		margin: 2px 0 0;
		accent-color: var(--accent);
	}
	input:focus-visible {
		outline: none;
		box-shadow: none;
	}
	.option-name {
		font-weight: 550;
	}
	.what {
		display: block;
		color: var(--ink-3);
	}
	.option:has(input:checked) .what {
		color: var(--ink-2);
	}
	@media (forced-colors: active) {
		.option:has(input:focus-visible) {
			outline: 2px solid;
		}
	}
</style>
