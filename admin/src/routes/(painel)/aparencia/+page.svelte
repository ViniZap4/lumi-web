<script lang="ts">
	// Theme and language as a page of its own: what the account menu links to where the menus of the top bar cannot open.
	import Appearance from '#lib/components/Appearance.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const c = $derived(i.t.common);
</script>

<svelte:head>
	<title>{c.appearance.open} · {c.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={c.appearance.open} />
<div class="choices"><Appearance theme={data.theme} langPref={data.langPref} /></div>

<style>
	.choices {
		max-width: 320px;
	}
</style>
