<script lang="ts" module>
	/** `warn` for the one that exposes or takes away. */
	export type Effect = string | { readonly warn: string };
</script>

<script lang="ts">
	// What a decision does, one line each.
	type Props = {
		items: readonly Effect[];
		/** They change with a choice beside them: announce them. The region is there before its first line. */
		live?: boolean;
	};
	let { items, live = false }: Props = $props();
</script>

{#if live || items.length}
	<!-- The live region is around the list, and the list says it is one: without bullets some browsers forget. -->
	<div role={live ? 'status' : undefined}>
		{#if items.length}
			<!-- svelte-ignore a11y_no_redundant_roles -->
			<ul class="effects" role="list">
				{#each items as e (typeof e === 'string' ? e : e.warn)}<li class:warn={typeof e !== 'string'}>{typeof e === 'string' ? e : e.warn}</li>{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.effects {
		margin: 0 0 0.9rem;
		padding: 0 0 0 0.9rem;
		border-left: 2px solid var(--hairline);
		list-style: none;
	}
	.effects li {
		padding: 2px 0;
	}
	.effects .warn {
		color: var(--color-warning);
	}
</style>
