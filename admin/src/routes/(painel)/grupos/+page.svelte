<script lang="ts">
	// The list is in the layout.
	import PaneRest from '#lib/components/PaneRest.svelte';
	import { i18n } from '#lib/i18n/use.ts';

	const i = i18n();
	const t = $derived(i.t.groups);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PaneRest pick={t.pick} about={t.subtitle} />
