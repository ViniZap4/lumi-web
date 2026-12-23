<script lang="ts">
	// What a thing is, label and value, on the columns of the rows above and below it. Nothing to act on, so no cursor.
	type Props = { items: readonly { readonly label: string; readonly value: string; /** After the value, outside its text direction. */ readonly note?: string; readonly mono?: boolean; readonly warn?: boolean }[] };
	let { items }: Props = $props();
</script>

<dl>
	{#each items as it (it.label)}<div><dt>{it.label}</dt><dd class:mono={it.mono} class:warn={it.warn}><bdi>{it.value}</bdi>{#if it.note}{' '}{it.note}{/if}</dd></div>{/each}
</dl>

<style>
	dl {
		margin: 0;
	}
	div {
		display: grid;
		grid-template-columns: var(--col-name) minmax(0, 1fr);
		align-items: center;
		min-height: 36px;
		margin-inline: var(--inset);
	}
	dt {
		color: var(--ink-3);
	}
	dd {
		margin: 0;
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.warn {
		color: var(--color-warning);
	}
	@media (max-width: 719px) {
		div {
			grid-template-columns: minmax(0, 11rem) minmax(0, 1fr);
			gap: 12px;
		}
	}
</style>
