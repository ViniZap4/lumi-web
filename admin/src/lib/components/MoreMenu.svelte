<script lang="ts" module>
	export interface MoreItem {
		readonly label: string;
		readonly hint?: string;
		/** The letter that runs it from the page and from the open list. */
		readonly key?: string;
		readonly danger?: boolean;
		/** Opens the page's own dialog: nothing runs from the list without one. */
		readonly run: () => void;
	}
</script>

<script lang="ts">
	// The page's "Mais" list: what a person rarely does here, out of the header. A modal <dialog>, so it owns the
	// keyboard while it is open; each item keeps its own confirm and, on the page, its own key (SPEC-KEYMAP §4.6).
	import { tick } from 'svelte';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import Icon from './Icon.svelte';

	/** `about`: what the row's titles say, in text for whoever has no pointer. `row`: the "…" of one row; its keys belong to the row's own controls, and `m` to the page. */
	type Props = { items: readonly MoreItem[]; label: string; about?: string; row?: boolean };
	let { items, label, about = '', row = false }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.components.more);
	const uid = $props.id();
	let opener = $state<HTMLButtonElement>();
	let dialog = $state<HTMLDialogElement>();
	let open = $state(false);
	let place = $state({ top: 0, left: 0 });

	const buttons = () => Array.from(dialog?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

	function show() {
		const r = opener!.getBoundingClientRect();
		const width = document.documentElement.clientWidth;
		place = { top: r.bottom + 6, left: Math.max(8, Math.min(r.left, width - 268)) };
		open = true;
		dialog?.showModal();
		// Under a row at the foot of the window the list opens upwards, clear of the edge.
		const height = dialog?.offsetHeight ?? 0;
		place.top = Math.max(8, Math.min(place.top, window.innerHeight - height - 8));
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

{#if row}
	<button class="dots" type="button" data-opens-confirm bind:this={opener} aria-haspopup={items.length > 0 ? 'menu' : 'dialog'} aria-expanded={open} aria-label={fmt(items.length > 0 ? t.row : t.about, { name: label })} onclick={show}><Icon name="dots" /></button>
{:else}
	<button class="btn" type="button" data-key="m" data-opens-confirm bind:this={opener} aria-haspopup="menu" aria-expanded={open} onclick={show}>{t.open} <Icon name="chevronDown" size={12} /></button>
{/if}
<dialog bind:this={dialog} class="more" aria-labelledby="{uid}-t" aria-describedby={about ? `${uid}-a` : undefined} style:top="{place.top}px" style:left="{place.left}px" {onkeydown}
	oncancel={(e) => { e.preventDefault(); hide(); }} onclick={(e) => { if (e.target === dialog) hide(); }}>
	<p class="head" id="{uid}-t">{label}</p>
	{#if about}<p class="about" id="{uid}-a">{about}</p>{/if}
	{#if items.length > 0}<div role="menu" aria-labelledby="{uid}-t">
		{#each items as it, n (it.label)}
			{#if it.danger && n > 0 && !items[n - 1].danger}<hr />{/if}
			<button type="button" role="menuitem" tabindex="-1" class:danger={it.danger} data-key={row ? undefined : it.key} data-opens-confirm data-legend={it.label} onclick={() => pick(it)}>{@render face(it)}</button>
		{/each}
	</div>{/if}
	<p class="foot" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> {t.move} <kbd>Enter</kbd> {t.pick} <kbd>Esc</kbd> {t.back}</p>
</dialog>

<style>
	.dots {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		margin-right: -6px;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: none;
		color: var(--ink-2);
		cursor: pointer;
	}
	.more {
		position: fixed;
		right: auto;
		bottom: auto;
		width: 260px;
		max-height: calc(100vh - 6rem);
		margin: 0;
		padding: 4px;
		overflow-y: auto;
		border: 1px solid var(--hairline);
		border-radius: var(--radius);
		background: var(--plane-read);
		color: var(--ink-1);
		box-shadow: var(--elev-3);
	}
	.more::backdrop {
		background: transparent;
	}
	.head,
	.foot {
		margin: 0;
		padding: 6px 8px;
		font-size: 12px;
		color: var(--ink-3);
	}
	.about {
		margin: 0;
		padding: 0 8px 8px;
		font-size: 13px;
		color: var(--ink-2);
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.foot {
		display: flex;
		align-items: center;
		gap: 5px;
		margin-top: 4px;
		border-top: 1px solid var(--hairline-soft);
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
		color: var(--ink-1);
		font: inherit;
		font-weight: 540;
		text-align: left;
		cursor: pointer;
	}
	button[role='menuitem']:is(:hover, :focus) {
		background: var(--tint-hover);
	}
	button[role='menuitem']:focus {
		background: var(--lamp);
		box-shadow: var(--lamp-edge);
	}
	.danger {
		color: var(--color-error) !important;
	}
	small {
		display: block;
		font-weight: 400;
		color: var(--ink-3);
	}
	hr {
		margin: 4px 8px;
		border: 0;
		border-top: 1px solid var(--hairline-soft);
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
