<script lang="ts" module>
	export interface MoreItem {
		readonly label: string;
		readonly hint?: string;
		/** The letter that runs it from the page and from the open list. */
		readonly key?: string;
		readonly danger?: boolean;
		/** Opens the page's own dialog. */
		readonly run?: () => void;
		/** A harmless form action, sent as it is. */
		readonly action?: string;
	}
</script>

<script lang="ts">
	// The page's "Mais" list: what a person rarely does here, out of the header. A modal <dialog>, so it owns the
	// keyboard while it is open; each item keeps its own confirm and, on the page, its own key (SPEC-KEYMAP §4.6).
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { withToast } from '../enhance.ts';
	import { i18n } from '../i18n/use.ts';

	type Props = { items: readonly MoreItem[]; label: string };
	let { items, label }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.components.more);
	const uid = $props.id();
	let opener = $state<HTMLButtonElement>();
	let dialog = $state<HTMLDialogElement>();
	let open = $state(false);
	let place = $state({ top: 0, right: 0 });
	let pending = $state(false);

	const buttons = () => Array.from(dialog?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

	function show() {
		const r = opener!.getBoundingClientRect();
		const width = document.documentElement.clientWidth;
		place = { top: Math.max(8, r.bottom + 6), right: Math.max(8, Math.min(width - r.right, width - 268)) };
		open = true;
		dialog?.showModal();
		buttons()[0]?.focus();
	}
	function hide() {
		if (!open) return;
		dialog?.close();
		open = false;
		opener?.focus();
	}
	/** Also reached with the list closed, when the item's own key is pressed on the page. */
	async function pick(it: MoreItem) {
		hide();
		if (!it.run) return;
		await tick();
		it.run();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const all = buttons();
		const at = all.indexOf(document.activeElement as HTMLButtonElement);
		const go = (n: number) => all[(n + all.length) % all.length]?.focus();
		if (e.key === 'j' || e.key === 'ArrowDown') go(at + 1);
		else if (e.key === 'k' || e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1);
		else if (e.key === 'Home') go(0);
		else if (e.key === 'End') go(-1);
		else if (e.key === 'Escape' || e.key === 'm' || e.key === 'Tab') hide();
		else {
			const n = items.findIndex((it) => it.key === e.key);
			if (n < 0) return;
			all[n]?.click();
		}
		e.preventDefault();
		e.stopPropagation();
	}
</script>

{#snippet face(it: MoreItem)}
	<span class="what">{it.label}{#if it.hint}<small>{it.hint}</small>{/if}</span>
	{#if it.key}<kbd aria-hidden="true">{it.key}</kbd>{/if}
{/snippet}

<button class="btn ghost" type="button" data-key="m" data-opens-confirm bind:this={opener} aria-haspopup="menu" aria-expanded={open} onclick={show}>{t.open} <kbd aria-hidden="true">m</kbd></button>
<dialog bind:this={dialog} class="more" aria-labelledby="{uid}-t" style:top="{place.top}px" style:right="{place.right}px" {onkeydown}
	oncancel={(e) => { e.preventDefault(); hide(); }} onclick={(e) => { if (e.target === dialog) hide(); }}>
	<p class="head" id="{uid}-t">{label}</p>
	<div role="menu" aria-labelledby="{uid}-t">
		{#each items as it, n (it.label)}
			{#if it.danger && n > 0 && !items[n - 1].danger}<hr />{/if}
			{#if it.action}
				<form method="POST" action={it.action} use:enhance={withToast({ pending: (on) => (pending = on) })}>
					<button type="submit" role="menuitem" tabindex="-1" data-key={it.key} data-confirm disabled={pending} onclick={() => pick(it)}>{@render face(it)}</button>
				</form>
			{:else}
				<button type="button" role="menuitem" tabindex="-1" class:danger={it.danger} data-key={it.key} data-opens-confirm data-legend={it.label} onclick={() => pick(it)}>{@render face(it)}</button>
			{/if}
		{/each}
	</div>
	<p class="foot" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> {t.move} <kbd>Enter</kbd> {t.pick} <kbd>Esc</kbd> {t.back}</p>
</dialog>

<style>
	.more {
		position: fixed;
		left: auto;
		bottom: auto;
		width: 260px;
		max-height: calc(100vh - 6rem);
		margin: 0;
		padding: 4px;
		overflow-y: auto;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius);
		background: var(--color-surface);
		color: var(--color-text);
		box-shadow: var(--shadow-2);
	}
	.more::backdrop {
		background: transparent;
	}
	.head,
	.foot {
		margin: 0;
		padding: 6px 8px;
		font-size: 12px;
		color: var(--color-text-dim);
	}
	.foot {
		display: flex;
		align-items: center;
		gap: 5px;
		margin-top: 4px;
		border-top: 1px solid var(--color-separator);
	}
	button[role='menuitem'] {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		width: 100%;
		min-height: 30px;
		padding: 4px 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		font: inherit;
		font-weight: 540;
		text-align: left;
		cursor: pointer;
	}
	button[role='menuitem']:is(:hover, :focus) {
		background: var(--color-selected-bg);
	}
	button[role='menuitem']:focus {
		box-shadow: inset 2px 0 0 var(--color-primary);
	}
	.danger {
		color: var(--color-error) !important;
	}
	small {
		display: block;
		font-weight: 400;
		color: var(--color-text-dim);
	}
	hr {
		margin: 4px 8px;
		border: 0;
		border-top: 1px solid var(--color-separator);
	}
	@media (pointer: coarse) {
		button[role='menuitem'] {
			min-height: 44px;
		}
		.foot {
			display: none;
		}
	}
</style>
