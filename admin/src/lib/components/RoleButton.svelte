<script lang="ts">
	// A role a row shows, and the control that changes it: plain text until the row has the cursor (or the pointer).
	import { i18n } from '../i18n/use.ts';
	import Icon from './Icon.svelte';

	/** `role` is null for someone without a direct one: the control then offers to give it. */
	type Props = { role: string | null; /** What it shows came through a group: there is no role of their own to change yet. */ give?: boolean; onclick: () => void };
	let { role, give = role === null, onclick }: Props = $props();
	const t = $derived(i18n().t.members);
	const legend = $derived(give ? t.give : t.changeRole);
</script>

<button class="role" class:none={role === null} type="button" data-key="r" data-opens-confirm data-legend={legend} {onclick}>
	{#if role !== null}<span class="sr-only">{legend}:{' '}</span>{/if}{role ?? t.give}<Icon name="chevronDown" size={12} />
</button>

<style>
	.role {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 25px;
		white-space: nowrap;
		margin-left: -8px;
		padding: 0 7px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-1);
		font: inherit;
		cursor: pointer;
	}
	.role :global(svg) {
		color: var(--ink-3);
	}
	.none {
		color: var(--ink-3);
	}
	:global(tr[data-cursor]) .role,
	:global(tr:hover) .role {
		background: var(--fill);
	}
	@media (pointer: coarse) {
		.role {
			min-height: 36px;
			border-color: var(--hairline);
		}
		:global(.rows) .role {
			margin-left: 0;
			padding: 0;
			border-color: transparent;
			background: none;
		}
	}
</style>
