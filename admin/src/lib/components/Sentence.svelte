<script lang="ts">
	import { type Word, aboutOf } from '#lib/audit.ts';

	/** `plain`: names without links, inside a control that opens the whole row. */
	type Props = { words: readonly Word[]; plain?: boolean };
	let { words, plain = false }: Props = $props();
	const about = $derived(aboutOf(words));
</script>

{#each words as w, n (n)}{#if w.href && !plain}<a class="name" href={w.href} title={w.title} data-open={w.href === about ? '' : undefined}>{w.text}</a>{:else if w.name}<span class="name" title={w.title}>{w.text}</span>{:else}{w.text}{/if}{/each}

<style>
	.name {
		font-weight: 600;
		color: var(--ink-1);
		text-decoration: none;
		overflow-wrap: anywhere;
		/* A name with direction marks in it must not reorder the sentence around it. */
		unicode-bidi: isolate;
	}
	a.name:hover {
		text-decoration: underline;
	}
</style>
