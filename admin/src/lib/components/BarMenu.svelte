<script lang="ts">
	// A button of the top bar and what it opens. A disclosure, so it opens and works without JavaScript. While it is open
	// `j` and `k` move among its items (`data-item`) and Esc closes it.
	import type { Snippet } from 'svelte';
	import { onScreen } from '#lib/keys/dom.ts';

	type Props = {
		/** Its name for a screen reader: what the button shows may be an icon alone. */
		label: string;
		/** Its name in the tooltip, while the button shows no words. */
		tip: string;
		tipKeys?: string;
		/** What the button shows. */
		face: Snippet;
		/** Gets what closes it, for an item that opens something else. */
		children: Snippet<[() => void]>;
		/** What the keyboard layer and the account menu look for. */
		id?: string;
		/** Where the focus goes on closing when its own button is not on screen. */
		back?: string;
	};
	let { label, tip, tipKeys, face, children, id, back }: Props = $props();

	let box: HTMLDetailsElement | undefined = $state();
	const items = () => Array.from(box?.querySelectorAll<HTMLElement>('[data-item]') ?? []);
	function close(focus: boolean) {
		if (!box?.open) return;
		box.open = false;
		if (!focus) return;
		const button = box.querySelector('summary');
		(onScreen(button) || !back ? button : document.querySelector<HTMLElement>(back))?.focus();
	}
	function ontoggle() {
		if (box?.open && !box.querySelector('.pop')?.contains(document.activeElement)) items()[0]?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (!box?.open || e.ctrlKey || e.metaKey || e.altKey) return;
		const all = items();
		const step = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0;
		if (e.key === 'Escape') close(true);
		else if (step && all.length) {
			const at = all.indexOf(document.activeElement as HTMLElement);
			all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length].focus();
		} else return;
		e.preventDefault();
		e.stopPropagation();
	}
</script>

<svelte:window onpointerdown={(e) => box && !box.contains(e.target as Node) && close(false)} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<details bind:this={box} {id} {ontoggle} {onkeydown} onclick={(e) => e.target instanceof Element && e.target.closest('.pop a') && close(false)} onfocusout={(e) => e.relatedTarget && !box?.contains(e.relatedTarget as Node) && close(false)}>
	<summary aria-label={label} data-tip={tip} data-tip-keys={tipKeys}>{@render face()}</summary>
	<div class="pop">{@render children(() => close(true))}</div>
</details>

<style>
	details {
		position: relative;
	}
	summary {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-width: 32px;
		height: 32px;
		padding: 0 7px;
		border-radius: var(--radius);
		color: var(--ink-2);
		list-style: none;
		white-space: nowrap;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover,
	details[open] > summary {
		background: var(--tint-hover);
		color: var(--ink-1);
	}
	.pop {
		position: absolute;
		z-index: 40;
		top: calc(100% + 6px);
		right: 0;
		width: 256px;
		max-width: calc(100vw - 16px);
		padding: 12px;
		border: 1px solid var(--hairline);
		border-radius: var(--radius-lg);
		background: var(--plane-read);
		box-shadow: var(--elev-3);
	}
	.pop :global([data-item]) {
		display: flex;
		align-items: center;
		gap: 10px;
		width: calc(100% + 12px);
		min-height: 32px;
		margin: 0 -6px;
		padding: 0 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--ink-1);
		font: inherit;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.pop :global([data-item]:hover) {
		background: var(--tint-hover);
	}
	.pop :global([data-item]:focus-visible) {
		background: var(--accent-soft);
		box-shadow: var(--lamp-edge);
	}
	.pop :global([data-item] > svg) {
		color: var(--ink-3);
	}
	.pop :global([data-item] > kbd) {
		margin-left: auto;
	}
	@media (max-width: 899px) {
		summary {
			min-width: 40px;
			height: 40px;
		}
		.pop :global([data-item]) {
			min-height: 44px;
		}
	}
</style>
