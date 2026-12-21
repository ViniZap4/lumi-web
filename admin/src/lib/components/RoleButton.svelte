<script lang="ts">
	// A role a row shows, and the control that changes it: plain text until the row has the cursor (or the pointer).
	import { i18n } from '../i18n/use.ts';
	import Icon from './Icon.svelte';

	/** `role` is null for someone without a direct one: the control then offers to give it. */
	type Props = { role: string | null; onclick: () => void };
	let { role, onclick }: Props = $props();
	const t = $derived(i18n().t.members);
</script>

<button class="role" class:none={role === null} type="button" data-key="r" data-opens-confirm data-legend={role === null ? t.give : t.changeRole} {onclick}>
	{#if role !== null}<span class="sr-only">{t.changeRole}: </span>{/if}{role ?? t.give}<Icon name="chevronDown" size={12} />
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
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
	}
	.role :global(svg) {
		color: var(--color-text-dim);
	}
	.none {
		color: var(--color-text-dim);
	}
	:global(tr[data-cursor]) .role,
	:global(tr:hover) .role {
		border-color: var(--color-border-strong);
		background: var(--color-background);
	}
	@media (pointer: coarse) {
		.role {
			min-height: 36px;
			border-color: var(--color-border-strong);
		}
	}
</style>
