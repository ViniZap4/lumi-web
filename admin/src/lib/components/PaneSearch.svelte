<script lang="ts">
	// The search of a list with a page beside it, and what filters it (`children`).
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	type Props = {
		root: string;
		q: string;
		label: string;
		placeholder: string;
		/** What else is filtered, so a search keeps it. */
		keep?: Readonly<Record<string, string | null>>;
		children?: Snippet;
	};
	let { root, q, label, placeholder, keep = {}, children }: Props = $props();
	const uid = $props.id();
</script>

<div class="tools">
	<form method="GET" action={root} class="search" role="search">
		{#each Object.entries(keep) as [name, value] (name)}{#if value}<input type="hidden" {name} {value} />{/if}{/each}
		<label class="sr-only" for={uid}>{label}</label>
		<span class="search-icon"><Icon name="search" size={16} /></span>
		<input id={uid} name="busca" type="search" {placeholder} value={q} maxlength="64" autocomplete="off" spellcheck="false" />
	</form>
	{@render children?.()}
</div>

<style>
	.tools {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-bottom: 8px;
		padding: 0 8px;
	}
	.search {
		flex: 1;
		min-width: 0;
	}
</style>
