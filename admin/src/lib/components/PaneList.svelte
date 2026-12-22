<script lang="ts">
	// The rows of a list with a page beside it (Split.svelte): a name and one value each.
	import type { Snippet } from 'svelte';

	type Props = { /** What the two columns are, for screen readers. */ cols: readonly [string, string]; children: Snippet };
	let { cols, children }: Props = $props();
</script>

<table class="picks">
	<colgroup><col /><col class="value" /></colgroup>
	<thead class="sr-only">
		<tr>{#each cols as c (c)}<th scope="col">{c}</th>{/each}</tr>
	</thead>
	<tbody>{@render children()}</tbody>
</table>

<style>
	.picks {
		width: 100%;
		table-layout: fixed;
		border-collapse: collapse;
	}
	.value {
		width: 104px;
	}
</style>
