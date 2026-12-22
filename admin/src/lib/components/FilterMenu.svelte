<script lang="ts" module>
	export interface FilterOption {
		readonly label: string;
		readonly href: string;
		/** The one in force. The first option is the list as it comes, with nothing filtered. */
		readonly on: boolean;
	}
</script>

<script lang="ts">
	// A filter beside the search: closed, it says what is in force; open, its options are links (or a small form). A
	// <details>, so it works before the page's script does. While open it owns j, k and Esc.
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	type Props = {
		/** What it filters by. */
		label: string;
		options?: readonly FilterOption[];
		/** What is in force, when no option says it. */
		value?: string;
		/** Something is being filtered. */
		set?: boolean;
		open?: boolean;
		/** In place of the options. */
		children?: Snippet;
	};
	let { label, options = [], value, set = options.length > 0 && !options[0].on, open = false, children }: Props = $props();
	const shown = $derived(value ?? options.find((o) => o.on)?.label ?? label);

	let box: HTMLDetailsElement | undefined = $state();
	const links = () => Array.from(box?.querySelectorAll<HTMLAnchorElement>('ul a') ?? []);
	const inside = (e: Event) => !!box?.contains(e.target as Node);
	function close(focus: boolean) {
		if (!box?.open) return;
		box.open = false;
		if (focus) box.querySelector('summary')?.focus();
	}
	function ontoggle() {
		const pop = box?.open ? box.querySelector<HTMLElement>('.pop') : null;
		if (pop) {
			// Inside the pane it is in, wherever its button stands.
			pop.style.translate = '';
			const r = pop.getBoundingClientRect();
			const left = (box!.closest('[data-pane], main')?.getBoundingClientRect().left ?? 0) + 8;
			const by = r.left < left ? left - r.left : Math.min(0, document.documentElement.clientWidth - 8 - r.right);
			if (by) pop.style.translate = `${by}px`;
		}
		if (pop && !pop.contains(document.activeElement)) (pop.querySelector<HTMLElement>('[aria-current], [aria-invalid]') ?? pop.querySelector<HTMLElement>('a, input:not([type="hidden"])'))?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (!box?.open || e.ctrlKey || e.metaKey || e.altKey) return;
		const all = links();
		const at = all.indexOf(document.activeElement as HTMLAnchorElement);
		const step = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0;
		if (e.key === 'Escape') close(true);
		else if (step && all.length) all[(at < 0 ? (step > 0 ? 0 : -1) : at + step + all.length) % all.length || 0]?.focus();
		else return;
		e.preventDefault();
		e.stopPropagation();
	}
</script>

<svelte:window onpointerdown={(e) => inside(e) || close(false)} />

<!-- Choosing closes it: the page stays, only the list changes. -->
<!-- The links and the form in it are the controls; the element only hears them. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<details class="menu" class:set {open} bind:this={box} {ontoggle} {onkeydown} onsubmit={() => close(true)} onclick={(e) => e.target instanceof Element && e.target.closest('a') && close(true)} onfocusout={(e) => e.relatedTarget instanceof Node && !box?.contains(e.relatedTarget) && close(false)}>
	<summary><span class="sr-only">{label}:{' '}</span>{shown}<Icon name="chevronDown" size={12} /></summary>
	<div class="pop">
		{#if children}{@render children()}{:else}
			<ul>
				{#each options as o (o.href)}<li><a href={o.href} aria-current={o.on ? 'true' : undefined}>{o.label}{#if o.on}<Icon name="check" size={14} />{/if}</a></li>{/each}
			</ul>
		{/if}
	</div>
</details>

<style>
	.menu {
		position: relative;
	}
	summary {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 34px;
		padding: 0 8px 0 10px;
		border-radius: var(--radius);
		color: var(--ink-3);
		list-style: none;
		white-space: nowrap;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover,
	.menu[open] > summary {
		background: var(--tint-hover);
		color: var(--ink-1);
	}
	.set > summary {
		background: var(--surface-2);
		color: var(--ink-1);
		font-weight: 600;
	}
	.pop {
		position: absolute;
		z-index: 10;
		top: calc(100% + 6px);
		right: 0;
		min-width: 220px;
		max-width: calc(100vw - 32px);
		padding: 4px;
		border: 1px solid var(--hairline);
		border-radius: var(--radius);
		background: var(--plane-read);
		box-shadow: var(--elev-3);
	}
	ul {
		max-height: min(420px, 60vh);
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	a {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 30px;
		padding: 4px 8px;
		border-radius: var(--radius-sm);
		color: var(--ink-1);
		text-decoration: none;
	}
	a:hover {
		background: var(--tint-hover);
	}
	a:focus-visible {
		outline: none;
		background: var(--lamp);
		box-shadow: var(--lamp-edge);
	}
	a[aria-current] {
		font-weight: 600;
	}
	@media (max-width: 719px) {
		.pop {
			right: auto;
			left: 0;
		}
		summary {
			min-height: 40px;
		}
	}
	@media (pointer: coarse) {
		a {
			min-height: 44px;
		}
	}
</style>
