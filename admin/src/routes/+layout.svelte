<script lang="ts">
	import '#lib/theme.css';
	import '#lib/themes.gen.css';
	import { i18n } from '#lib/i18n/use.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const c = $derived(i.t.common);
</script>

<svelte:head>
	<title>{c.brand.pageTitle}</title>
</svelte:head>

{#if data.insecure}
	<div class="banner alert insecure" role="alert">
		<strong>{c.insecure.title}</strong> {c.insecure.body}
	</div>
{/if}

{@render children()}

<style>
	.insecure {
		margin: 0.75rem;
	}
</style>
