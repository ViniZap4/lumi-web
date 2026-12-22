<script lang="ts">
	import { page } from '$app/state';
	import Disc from '#lib/components/Disc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import LoadingState from '#lib/components/LoadingState.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import PaneList from '#lib/components/PaneList.svelte';
	import PaneRow from '#lib/components/PaneRow.svelte';
	import PaneSearch from '#lib/components/PaneSearch.svelte';
	import Split from '#lib/components/Split.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { listQuery, withQuery } from '#lib/panes.ts';
	import { SHELF_ORDERS, type Shelf } from '#lib/shelf.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t.vaults);
	const f = $derived(i.f);
	/** Beside a book the list comes after the page: the one that was on screen stays until then. */
	let last = $state.raw<Shelf | null>(null);
	const shelf = $derived(data.shelf instanceof Promise ? last : data.shelf);
	$effect.pre(() => {
		const got = data.shelf;
		if (!(got instanceof Promise)) return void (last = got);
		let current = true;
		void got.then((s) => current && (last = s));
		return () => void (current = false);
	});
	const orderName = (o: (typeof SHELF_ORDERS)[number]) => (o === 'nome' && !shelf?.named ? t.order.slug : t.order[o]);
	const orders = $derived(SHELF_ORDERS.map((o) => ({ label: orderName(o), href: withQuery('/cofres', listQuery({ busca: shelf?.q, ordem: o === 'nome' ? null : o })), on: shelf?.order === o })));
	/** Not for a search, nor for a later page of the list. */
	const count = $derived(!shelf || shelf.failed || shelf.q || (shelf.order === 'nome' && shelf.query) ? undefined : shelf.cut ? `${shelf.cut.of}${shelf.cut.more ? '+' : ''}` : `${shelf.items.length}${shelf.next ? '+' : ''}`);
	const bySize = $derived(shelf?.order === 'tamanho');
	const deleted = $derived(typeof page.data.deleted === 'string' ? page.data.deleted : null);
</script>

<Split root="/cofres" id="book-list" title={t.title} failed={shelf?.failed} {count}>
	{#snippet list()}
		{#if deleted}
			<div class="banner ok" role="status"><Icon name="check" /><p>{fmt(t.deleted, { name: deleted })}</p></div>
		{/if}
		{#if !shelf}
			<LoadingState />
			<noscript><a class="btn small" href="/cofres">{t.title}</a></noscript>
		{:else}
			<PaneSearch root="/cofres" q={shelf.q} label={t.searchLabel} placeholder={t.searchPlaceholder} keep={{ ordem: shelf.order === 'nome' ? null : shelf.order }}>
				<!-- An order hides nothing, so it never looks like a filter that is on. -->
				<FilterMenu label={t.order.label} options={orders} set={false} />
			</PaneSearch>
			{#if shelf.items.length === 0}
				<EmptyState title={shelf.q ? t.emptySearchTitle : t.emptyTitle} description={shelf.q ? t.emptySearchDesc : t.emptyDesc}>
					{#if shelf.q}<a class="btn small" href="/cofres">{t.clear}</a>{/if}
				</EmptyState>
			{:else}
				<PaneList cols={[t.cols.vault, bySize ? t.order.tamanho : t.cols.lastChange]}>
					{#each shelf.items as v (v.id)}
						<PaneRow path="/cofres/{v.id}" query={shelf.query} id={v.id} valueTitle={bySize ? undefined : f.formatDateTime(v.lastChangeAt)}>
							{#snippet icon()}<Disc icon={v.federation ? 'link' : 'book'} />{/snippet}
							{v.name || v.slug}{#if v.federation}<span class="sr-only"> · {t.cols.federation}</span>{/if}
							{#snippet value()}{#if bySize}{f.formatBytes(v.crdtBytes)}{:else}{v.lastChangeAt ? f.formatRelative(v.lastChangeAt) : '—'}{/if}{/snippet}
						</PaneRow>
					{/each}
				</PaneList>
			{/if}
			{#if shelf.cut}<p class="hint cut">{fmt(shelf.cut.more ? t.order.partial : t.order.first, { n: f.formatInt(shelf.items.length), of: f.formatInt(shelf.cut.of) })}</p>{/if}
			<Pager next={shelf.next} label={t.pagerLabel} at={{ path: '/cofres', query: shelf.query }} />
		{/if}
	{/snippet}
	{@render children()}
</Split>

<style>
	.cut {
		margin: 8px;
	}
</style>
