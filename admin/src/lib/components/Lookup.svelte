<script lang="ts">
	// A search-as-you-type picker over one of the panel's `/lookup/...` routes (an ARIA combobox): arrows move, Enter
	// picks, Esc closes the list before it closes the dialog. A result the contract would refuse shows why and cannot
	// be picked. Mount it with the dialog, so every opening starts from an empty search.
	import type { LookupItem } from '../members.ts';
	import { i18n } from '../i18n/use.ts';

	type Props = {
		/** The route that answers `{items: LookupItem[]}` for `?busca=`. */
		source: '/lookup/people' | '/lookup/books';
		/** The form field that carries the picked id. */
		name: string;
		label: string;
		hint: string;
		picked?: LookupItem | null;
		/** Why a result cannot be picked here, beyond what the route already says. */
		block?: (item: LookupItem) => string | null;
	};
	let { source, name, label, hint, picked = $bindable(null), block }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.members.picker);
	const uid = $props.id();
	let text = $state('');
	let items = $state<LookupItem[]>([]);
	let status = $state<'idle' | 'busy' | 'done' | 'failed'>('idle');
	let open = $state(false);
	let at = $state(-1);
	let run = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const reason = (it: LookupItem) => block?.(it) ?? (it.block ? t.block[it.block] : null);

	$effect(() => () => clearTimeout(timer));

	function oninput() {
		picked = null;
		clearTimeout(timer);
		const mine = ++run;
		const q = text.trim();
		at = -1;
		if (q === '') {
			open = false;
			status = 'idle';
			return;
		}
		open = true;
		status = 'busy';
		timer = setTimeout(() => void search(q, mine), 200);
	}

	async function search(q: string, mine: number) {
		let found: LookupItem[] | null = null;
		try {
			const res = await fetch(`${source}?busca=${encodeURIComponent(q)}`);
			// A redirect is the login page: the session ended.
			if (res.ok && !res.redirected) found = ((await res.json()) as { items: LookupItem[] }).items;
		} catch {
			found = null;
		}
		if (mine !== run) return;
		items = found ?? [];
		status = found ? 'done' : 'failed';
		at = items.findIndex((it) => !reason(it));
	}

	function pick(it: LookupItem) {
		if (reason(it)) return;
		run++;
		clearTimeout(timer);
		picked = it;
		text = it.title;
		open = false;
	}

	function move(delta: number) {
		for (let n = at + delta; n >= 0 && n < items.length; n += delta) {
			if (!reason(items[n])) {
				at = n;
				document.getElementById(`${uid}-o${n}`)?.scrollIntoView?.({ block: 'nearest' });
				return;
			}
		}
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.isComposing) return;
		if (e.key === 'Enter' && !picked) {
			// Never submits half a choice.
			e.preventDefault();
			if (open && items[at]) pick(items[at]);
		} else if (e.key === 'Escape' && open) {
			e.preventDefault();
			e.stopPropagation();
			open = false;
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (open) move(e.key === 'ArrowDown' ? 1 : -1);
			else if (items.length > 0 && !picked && text.trim() !== '') open = true;
		}
	}
</script>

<div class="field lookup">
	<label for="{uid}-in">{label}</label>
	<input type="hidden" {name} value={picked?.id ?? ''} />
	<input id="{uid}-in" type="text" role="combobox" bind:value={text} {oninput} {onkeydown} onblur={() => (open = false)}
		aria-expanded={open} aria-controls="{uid}-list" aria-autocomplete="list" aria-describedby="{uid}-hint"
		aria-activedescendant={open && at >= 0 ? `${uid}-o${at}` : undefined}
		maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false" />
	<div class="pop" hidden={!open}>
		<!-- mousedown must not blur the input before the click lands -->
		<ul id="{uid}-list" role="listbox" aria-label={label} onmousedown={(e) => e.preventDefault()}>
			{#each items as it, n (it.id)}
				{@const why = reason(it)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<li id="{uid}-o{n}" role="option" aria-selected={n === at} aria-disabled={why ? 'true' : undefined} onclick={() => pick(it)}>
					<span class="title">{it.title}</span>
					{#if it.sub}<span class="muted">{it.sub}</span>{/if}
					{#if why}<span class="why">{why}</span>{/if}
				</li>
			{/each}
		</ul>
		{#if status !== 'done' || items.length === 0}
			<p class="state">{status === 'failed' ? t.failed : status === 'done' ? t.none : t.searching}</p>
		{/if}
	</div>
	<span class="sr-only" role="status">{open && status === 'done' ? i.f.plural(t.results, items.length) : ''}</span>
	<small class="muted" id="{uid}-hint">{hint}</small>
</div>

<style>
	.pop {
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius);
		background: var(--color-surface-2);
		max-height: 13rem;
		overflow-y: auto;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.15rem 0.5rem;
		padding: 0.4rem 0.7rem;
		cursor: pointer;
	}
	li[aria-selected='true'] {
		background: var(--color-selected-bg);
		box-shadow: inset 2px 0 0 var(--color-primary);
	}
	li[aria-disabled='true'] {
		cursor: default;
	}
	li[aria-disabled='true'] .title {
		color: var(--color-text-dim);
	}
	.title {
		font-weight: 600;
	}
	.why {
		margin-left: auto;
		font-size: 0.8rem;
		color: var(--color-text-dim);
	}
	.state {
		margin: 0;
		padding: 0.5rem 0.7rem;
		color: var(--color-text-dim);
	}
</style>
