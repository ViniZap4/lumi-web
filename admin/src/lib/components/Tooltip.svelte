<script lang="ts">
	// One tooltip for every control that shows only an icon: `data-tip` is its name, `data-tip-keys` its key. A control
	// whose own words are on screen (`data-name`) has none. The name for a screen reader is never this one: it only adds
	// the key.
	import { tick } from 'svelte';
	import { page } from '$app/state';

	const WAIT = 400;
	const LEAVE = 120;
	let tip = $state<{ name: string; keys: string; side: boolean; top: number; left: number } | null>(null);
	let box: HTMLElement | undefined = $state();
	let at: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const target = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null);
	const bare = (el: HTMLElement) => (el.querySelector<HTMLElement>('[data-name]')?.offsetWidth ?? 0) <= 1;

	function hide() {
		clearTimeout(timer);
		at?.removeAttribute('aria-describedby');
		at = tip = null;
	}
	async function show(el: HTMLElement) {
		hide();
		// An open menu says the rest itself.
		if (!el.isConnected || !bare(el) || el.closest('details[open]')) return;
		const r = el.getBoundingClientRect();
		const side = el.closest('[data-tips="side"]') !== null;
		const keys = el.dataset.tipKeys ?? '';
		at = el;
		if (keys) el.setAttribute('aria-describedby', 'tip-keys');
		tip = { name: el.dataset.tip ?? '', keys, side, top: side ? r.top + r.height / 2 - 14 : r.bottom + 8, left: side ? r.right + 8 : r.left + r.width / 2 };
		await tick();
		if (!tip || side || !box) return;
		const half = box.offsetWidth / 2;
		tip.left = Math.max(8 + half, Math.min(window.innerWidth - 8 - half, tip.left));
	}
	function onpointerover(e: PointerEvent) {
		if (e.pointerType === 'touch') return;
		const el = target(e);
		if (e.target instanceof Node && box?.contains(e.target)) return clearTimeout(timer);
		if (el && el === at) return clearTimeout(timer);
		clearTimeout(timer);
		// From one to its neighbour there is nothing to wait for.
		if (el) timer = setTimeout(() => void show(el), tip ? 0 : WAIT);
		else if (at && at !== document.activeElement) timer = setTimeout(hide, LEAVE);
	}
	function onfocusin(e: FocusEvent) {
		const el = target(e);
		if (el?.matches(':focus-visible')) void show(el);
		else hide();
	}
	/** The first Esc takes the tooltip away, and only that. */
	function onkeydowncapture(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !tip) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		hide();
	}
	$effect(() => {
		void page.url.pathname;
		hide();
	});
	$effect(() => hide);
</script>

<svelte:window {onkeydowncapture} onpointerdowncapture={hide} onclickcapture={hide} onresize={hide} />
<svelte:document {onpointerover} {onfocusin} onfocusout={hide} />

{#if tip}
	<div bind:this={box} class="tip" class:side={tip.side} role="tooltip" style:top="{tip.top}px" style:left="{tip.left}px">
		{tip.name}{#if tip.keys}<kbd id="tip-keys">{tip.keys}</kbd>{/if}
	</div>
{/if}

<style>
	.tip {
		position: fixed;
		z-index: 41;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 28px;
		padding: 0 10px;
		border-radius: 7px;
		background: var(--plane-panel);
		box-shadow: 0 0 0 1px var(--hairline), var(--elev-1);
		color: var(--ink-1);
		font-size: 12.5px;
		font-weight: 550;
		white-space: nowrap;
	}
	.tip:not(.side) {
		transform: translateX(-50%);
	}
	/* The way from the control to it. */
	.tip::before {
		content: '';
		position: absolute;
		inset: -10px;
	}
	kbd {
		position: relative;
		font-weight: 450;
	}
</style>
