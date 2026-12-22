<script lang="ts">
	import { page } from '$app/state';
	import Disc from '#lib/components/Disc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import PaneList from '#lib/components/PaneList.svelte';
	import PaneRow from '#lib/components/PaneRow.svelte';
	import PaneSearch from '#lib/components/PaneSearch.svelte';
	import Split from '#lib/components/Split.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t.vaults);
	const f = $derived(i.f);
	const shelf = $derived(data.shelf);
	const deleted = $derived(typeof page.data.deleted === 'string' ? page.data.deleted : null);
</script>

<Split root="/cofres" id="book-list" title={t.title} failed={shelf.failed} count={shelf.failed || shelf.query ? undefined : `${shelf.items.length}${shelf.next ? '+' : ''}`}>
	{#snippet list()}
		{#if deleted}
			<div class="banner ok" role="status"><Icon name="check" /><p>{fmt(t.deleted, { name: deleted })}</p></div>
		{/if}
		<PaneSearch root="/cofres" q={shelf.q} label={t.searchLabel} placeholder={t.searchPlaceholder} />
		{#if shelf.items.length === 0}
			<EmptyState title={shelf.q ? t.emptySearchTitle : t.emptyTitle} description={shelf.q ? t.emptySearchDesc : t.emptyDesc}>
				{#if shelf.q}<a class="btn small" href="/cofres">{t.clear}</a>{/if}
			</EmptyState>
		{:else}
			<PaneList cols={[t.cols.vault, t.cols.lastChange]}>
				{#each shelf.items as v (v.id)}
					<PaneRow path="/cofres/{v.id}" query={shelf.query} id={v.id} valueTitle={f.formatDateTime(v.lastChangeAt)}>
						{#snippet icon()}<Disc icon={v.federation ? 'link' : 'book'} />{/snippet}
						{v.name || v.slug}{#if v.federation}<span class="sr-only"> · {t.cols.federation}</span>{/if}
						{#snippet value()}{v.lastChangeAt ? f.formatRelative(v.lastChangeAt) : '—'}{/snippet}
					</PaneRow>
				{/each}
			</PaneList>
		{/if}
		<Pager next={shelf.next} label={t.pagerLabel} at={{ path: '/cofres', query: shelf.query }} />
	{/snippet}
	{@render children()}
</Split>
