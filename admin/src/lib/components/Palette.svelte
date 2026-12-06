<script module lang="ts">
	export type PaletteItem = { id: string; label: string; keys: string; available: boolean; run: () => void };
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { i18n } from '#lib/i18n/use.ts';

	type Props = { open?: boolean; items: readonly PaletteItem[] };
	let { open = $bindable(false), items }: Props = $props();

	const t = $derived(i18n().t.keys);
	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	let input: HTMLInputElement | undefined = $state();
	let query = $state('');
	let at = $state(0);

	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const hit = items.filter((x) => !q || x.label.toLowerCase().includes(q) || x.keys.toLowerCase().includes(q));
		// Available commands first; the rest stays listed (greyed) so the palette shows every action with its key.
		return [...hit.filter((x) => x.available), ...hit.filter((x) => !x.available)];
	});

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			query = '';
			at = 0;
			dialog.showModal();
			void tick().then(() => input?.focus());
		} else if (!open && dialog.open) {
			dialog.close();
		}
	});
	$effect(() => {
		void query;
		at = 0;
	});

	function pick(item: PaletteItem | undefined) {
		if (!item || !item.available) return;
		open = false;
		// After the dialog has closed, so a confirm that follows can take the focus.
		void tick().then(() => item.run());
	}
	function onkeydown(e: KeyboardEvent) {
		const n = shown.length;
		if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'n' || e.key === 'j'))) {
			e.preventDefault();
			at = n ? (at + 1) % n : 0;
		} else if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'p' || e.key === 'k'))) {
			e.preventDefault();
			at = n ? (at - 1 + n) % n : 0;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			pick(shown[at]);
		}
	}
</script>

<dialog bind:this={dialog} class="palette" aria-labelledby="{uid}-t" onclose={() => (open = false)} {onkeydown}>
	<h2 id="{uid}-t" class="sr-only">{t.palette.title}</h2>
	<input
		bind:this={input}
		bind:value={query}
		type="text"
		role="combobox"
		aria-expanded="true"
		aria-controls="{uid}-l"
		aria-activedescendant={shown[at] ? `${uid}-o${at}` : undefined}
		placeholder={t.palette.placeholder}
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
	/>
	<ul id="{uid}-l" role="listbox" aria-label={t.palette.list}>
		{#each shown as item, k (item.id)}
			<li id="{uid}-o{k}" role="option" aria-selected={k === at} aria-disabled={!item.available} class:on={k === at} class:off={!item.available}>
				<button type="button" tabindex="-1" onclick={() => pick(item)} onmousemove={() => (at = k)}>
					<span>{item.label}{#if !item.available}<small> · {t.palette.unavailable}</small>{/if}</span>
					<kbd>{item.keys}</kbd>
				</button>
			</li>
		{:else}
			<li class="none">{t.palette.empty}</li>
		{/each}
	</ul>
</dialog>

<style>
	dialog {
		top: 12vh;
		width: min(34rem, calc(100vw - 2rem));
		padding: 0;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		color: var(--color-text);
		box-shadow: var(--shadow-2);
		overflow: hidden;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.45);
	}
	input {
		width: 100%;
		padding: 0.8rem 1rem;
		border: 0;
		border-bottom: 1px solid var(--color-border);
		border-radius: 0;
		background: transparent;
		color: inherit;
		font: inherit;
	}
	input:focus-visible {
		outline: none;
		box-shadow: inset 0 -2px 0 var(--color-primary);
	}
	ul {
		max-height: 50vh;
		margin: 0;
		padding: 0.3rem;
		overflow-y: auto;
		list-style: none;
	}
	li button {
		display: flex;
		width: 100%;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.45rem 0.7rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	li.on button {
		background: var(--color-selected-bg);
	}
	li.off {
		color: var(--color-text-dim);
	}
	li.off button {
		cursor: default;
	}
	small {
		color: var(--color-text-dim);
	}
	kbd {
		font-family: var(--font-mono);
		font-size: 0.76rem;
		color: var(--color-text-dim);
	}
	.none {
		padding: 0.8rem;
		color: var(--color-text-dim);
	}
</style>
