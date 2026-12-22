<script lang="ts">
	import { type Word, aboutOf } from '#lib/audit.ts';

	/** `plain`: names without links, inside a control that opens the whole row. */
	type Props = { words: readonly Word[]; plain?: boolean };
	let { words, plain = false }: Props = $props();
	const about = $derived(aboutOf(words));
</script>

{#each words as w, n (n)}{#if w.href && !plain}<a class="name" href={w.href} data-open={w.href === about ? '' : undefined}>{w.text}</a>{:else if w.name}<span class="name">{w.text}</span>{:else}{w.text}{/if}{/each}

<style>
	.name {
		font-weight: 600;
		color: var(--ink-1);
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	a.name:hover {
		text-decoration: underline;
	}
</style>
